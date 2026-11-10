<?php
/**
 * Generating alt text for Media Library images.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Queue, charge, generate, write back.
 *
 * Splitting "queue it" from "do it" is the whole design, and it is not a
 * preference. Generating alt text is a model call of a few seconds per image; a
 * merchant selecting four hundred images cannot have that happen inside the
 * request that clicked the button. PHP would hit `max_execution_time` somewhere
 * in the middle, having already spent four hundred credits.
 *
 * So: `queue()` takes the credits and marks rows, and `drain()` does the work a
 * few images at a time. Two things drive `drain()` — the screen polls while any
 * work is outstanding, and a WP-Cron event covers the merchant who closes the
 * tab. Either can run; both are safe to run together.
 *
 * This mirrors the Wix app, which reached the same split for the same reason
 * (Cloudflare Workers have neither cron nor queue). The Shopify app can afford
 * real queue workers, so its controller enqueues Laravel jobs instead; the
 * charging rules here are its rules.
 */
class Clara_Audit_Alt_Text_Service {

	/**
	 * The cloud route that turns an image into a sentence.
	 *
	 * The request shape is the service's — see `generate_from_data()`.
	 */
	const GENERATE_PATH = '/api/generate-alt-text';

	/**
	 * Cron hook that drains the queue when nobody is watching.
	 */
	const CRON_HOOK = 'clara_audit_process_alt_text';

	/**
	 * Most images one request may queue.
	 *
	 * The Shopify app has no cap: `{select_all: true}` enqueues an entire
	 * catalogue in one synchronous loop. A merchant with four thousand images
	 * should get four thousand queued over several presses, not one request
	 * that dies halfway with the credits already spent.
	 */
	const MAX_BATCH = 200;

	/**
	 * Images one `drain()` call will attempt.
	 *
	 * Small enough to finish inside a normal PHP request, large enough that a
	 * poll every few seconds makes visible progress.
	 */
	const DRAIN_BATCH = 3;

	/**
	 * Seconds one `drain()` call may spend before it stops and leaves the rest
	 * for the next one. Below the 30s that shared hosts commonly allow.
	 */
	const DRAIN_BUDGET = 20;

	/**
	 * How long a row may sit in flight before it is written off and refunded.
	 *
	 * Thirty minutes, matching `ImageService::markStuckQueuedImages($user, 30)`.
	 */
	const STUCK_AFTER = 1800;

	/**
	 * Times one image is retried after a transient failure.
	 *
	 * A 429 or a brief outage used to write the image off: marked failed,
	 * refunded, and left for the merchant to notice and press the button again
	 * — which nobody does for image 94 of 200. Three attempts covers a rate
	 * limit and a restart; anything that fails three times in a row is not
	 * going to work on the fourth, and giving up honestly is better than a
	 * queue that never empties.
	 */
	const MAX_ATTEMPTS = 3;

	/**
	 * Most rows one sweep will settle.
	 *
	 * The sweep runs inline on a merchant's request, so it has to stay cheap.
	 * Whatever it does not reach is picked up by the next one.
	 */
	const SWEEP_LIMIT = 200;

	/**
	 * Largest base64 payload to send, in characters (~1.5MB decoded).
	 */
	const MAX_IMAGE_BASE64 = 2000000;

	/**
	 * What to ask the model for.
	 *
	 * The prompt Accessify uses on every platform, so an image is described
	 * the same way wherever it appears.
	 */
	const PROMPT = 'Generate concise and descriptive alt text for this image, suitable for visually impaired users. The text should be informative. If the image is purely decorative and adds no information, respond with only the word \'decorative\'. Otherwise, keep the description under 150 characters.';

	/**
	 * Hook the cron backstop in.
	 *
	 * @return void
	 */
	public static function register() {
		add_action( self::CRON_HOOK, array( __CLASS__, 'run_cron' ) );
	}

	/**
	 * Queue images and charge for them.
	 *
	 * @param int[] $ids Attachment ids.
	 * `$force` is what the "Regenerate" action on a single row passes. Without
	 * it, an image that already has alt text is skipped — see below.
	 *
	 * @param int[] $ids   Attachment ids.
	 * @param bool  $force Describe images that already have alt text.
	 * @return array|WP_Error {queued, skipped, described, charged, credits}
	 */
	public static function queue( array $ids, $force = false ) {
		self::sweep();

		$ids = array_slice( array_unique( array_map( 'intval', $ids ) ), 0, self::MAX_BATCH );

		$skipped   = 0;
		$described = 0;
		$eligible  = array();

		/*
		 * Two passes, and the split matters.
		 *
		 * Deciding what to charge for and then charging once is not just
		 * tidier than spending inside the loop — `Clara_Audit_Credits::spend()`
		 * is a read-modify-write of an option, so a two-hundred image batch
		 * was two hundred reads and two hundred writes of the same row in one
		 * request, each one a chance for a concurrent caller to interleave and
		 * overshoot the month's allowance.
		 */
		foreach ( $ids as $id ) {
			if ( ! Clara_Audit_Alt_Text_Repository::is_image( $id ) ) {
				++$skipped;

				continue;
			}

			$job = Clara_Audit_Alt_Text_Repository::job( $id );

			/*
			 * Re-queuing work already in flight is free — and, more to the
			 * point, is not queued twice. Pressing Generate again while a batch
			 * runs must not charge for the same image a second time.
			 */
			if ( $job && in_array( $job['status'], Clara_Audit_Alt_Text_Repository::in_flight(), true ) ) {
				++$skipped;

				continue;
			}

			/*
			 * An image that already has alt text is left alone unless the
			 * merchant asked for that particular image.
			 *
			 * Two things go wrong without this, and both are silent. Pressing
			 * "Select all / Generate" twice — which people do when a batch
			 * looks stalled — charges again for every image, so 150 images cost
			 * 300 credits. And the second pass replaces every description the
			 * merchant wrote by hand with a model sentence, with no undo
			 * beyond one row's `old_alt`.
			 *
			 * Checked against the alt text rather than the job status, because
			 * an image described in the block editor has no job row at all. The
			 * Shopify app has this same hole — ImageService charges for every
			 * id not currently queued, so an already-processed image is
			 * "fresh" again — and it is a bug there too, not a rule to port.
			 */
			if ( ! $force && '' !== trim( (string) Clara_Audit_Alt_Text_Repository::alt_text( $id ) ) ) {
				++$described;

				continue;
			}

			$eligible[] = $id;
		}

		$cost = Clara_Audit_Plans::ALT_TEXT_CREDIT_COST;

		// One read, one decision, one write — however many images there are.
		$charged = Clara_Audit_Credits::spend_for( count( $eligible ), $cost );

		// A balance that covers only part of the batch queues that part. The
		// rest is reported back rather than charged for and left undone.
		$eligible = array_slice( $eligible, 0, $charged );
		$queued   = count( $eligible );

		foreach ( $eligible as $id ) {
			Clara_Audit_Alt_Text_Repository::save_job(
				$id,
				array(
					'status'   => Clara_Audit_Alt_Text_Repository::STATUS_QUEUED,
					'message'  => '',
					'charged'  => 1,
					// A fresh request gets a fresh budget of retries; otherwise
					// an image that failed three times last month could never
					// be queued again.
					'attempts' => 0,
				)
			);
		}

		if ( 0 === $queued ) {
			if ( 0 === count( $ids ) ) {
				return new WP_Error(
					'clara_audit_no_images',
					__( 'Select at least one image.', 'clara-accessibility-audit-ai-alt-text' ),
					array( 'status' => 422 )
				);
			}

			/*
			 * Everything selected already had a description. Not an error the
			 * merchant did anything wrong to cause — say what happened and what
			 * to do instead, rather than "already being worked on", which is
			 * both untrue and unactionable.
			 */
			if ( $described > 0 && 0 === $charged ) {
				return new WP_Error(
					'clara_audit_already_described',
					sprintf(
						/* translators: %d: number of images. */
						_n(
							'%d image already has alt text. Use Regenerate on the row to replace it.',
							'All %d images already have alt text. Use Regenerate on a row to replace one.',
							$described,
							'clara-accessibility-audit-ai-alt-text'
						),
						$described
					),
					array( 'status' => 409 )
				);
			}

			if ( 0 === $charged && ! Clara_Audit_Credits::can_afford( Clara_Audit_Plans::ALT_TEXT_CREDIT_COST ) ) {
				return new WP_Error(
					'clara_audit_out_of_credits',
					sprintf(
						/* translators: %d: credits remaining. */
						__( 'You have %d AI credits left this month. Upgrade for more.', 'clara-accessibility-audit-ai-alt-text' ),
						Clara_Audit_Credits::remaining()
					),
					array( 'status' => 402 )
				);
			}

			return new WP_Error(
				'clara_audit_already_queued',
				__( 'Those images are already being worked on.', 'clara-accessibility-audit-ai-alt-text' ),
				array( 'status' => 409 )
			);
		}

		self::schedule();

		return array(
			'queued'    => $queued,
			'skipped'   => $skipped,
			'described' => $described,
			'charged'   => $charged,
			'credits'   => Clara_Audit_Credits::state(),
		);
	}

	/**
	 * Do some of the queued work.
	 *
	 * @param int $limit Images to attempt.
	 * @return array {processed, failed, retrying, remaining}
	 */
	public static function drain( $limit = self::DRAIN_BATCH ) {
		$started   = microtime( true );
		$processed = 0;
		$failed    = 0;
		$retrying  = 0;

		foreach ( Clara_Audit_Alt_Text_Repository::next_queued( (int) $limit ) as $id ) {
			if ( microtime( true ) - $started > self::DRAIN_BUDGET ) {
				break;
			}

			/*
			 * Whoever changes the row owns it. A cron run and the screen's poll
			 * can reach the same queued image at the same moment; without this
			 * they would both generate it and the merchant would pay twice.
			 */
			if ( ! Clara_Audit_Alt_Text_Repository::claim( $id ) ) {
				continue;
			}

			if ( self::process_one( $id ) ) {
				++$processed;

				continue;
			}

			/*
			 * A row put back on the queue is not a failure, and reporting it as
			 * one would have the screen tell a merchant that ninety images
			 * failed during a thirty-second rate limit — after which they all
			 * quietly succeed. `process_one()` returns false for both, so the
			 * row itself is what says which happened.
			 */
			$job = Clara_Audit_Alt_Text_Repository::job( $id );

			if ( $job && Clara_Audit_Alt_Text_Repository::STATUS_QUEUED === $job['status'] ) {
				++$retrying;
			} else {
				++$failed;
			}
		}

		$counts    = Clara_Audit_Alt_Text_Repository::counts();
		$remaining = $counts['queued_images'] + $counts['processing_images'];

		if ( $remaining > 0 ) {
			self::schedule();
		}

		return array(
			'processed' => $processed,
			'failed'    => $failed,
			'retrying'  => $retrying,
			'remaining' => $remaining,
		);
	}

	/**
	 * The cron backstop.
	 *
	 * @return void
	 */
	public static function run_cron() {
		self::sweep();
		self::drain();
	}

	/**
	 * Generate alt text for one image and store it.
	 *
	 * Assumes the caller owns the row — `drain()` claims it first. Calling this
	 * directly is for the single-image path and for tests.
	 *
	 * @param int $attachment_id Attachment.
	 * @return bool Whether it succeeded.
	 */
	public static function process_one( $attachment_id ) {
		$attachment_id = (int) $attachment_id;

		if ( ! Clara_Audit_Alt_Text_Repository::is_image( $attachment_id ) ) {
			self::fail( $attachment_id, __( 'That image is no longer in the Media Library.', 'clara-accessibility-audit-ai-alt-text' ) );

			return false;
		}

		$payload = self::image_payload( $attachment_id );

		if ( is_wp_error( $payload ) ) {
			self::fail( $attachment_id, $payload->get_error_message() );

			return false;
		}

		/*
		 * No retry inside the request.
		 *
		 * DRAIN_BUDGET is checked between images, so it bounds how many images
		 * a drain starts and not how long one takes. With the cloud client
		 * retrying three times at a 45-second timeout plus backoff, one image
		 * could hold a request open for well over two minutes — past the 30 to
		 * 60 seconds shared hosting allows, at which point PHP is killed
		 * mid-image, the row stays `processing` and charged, and nothing frees
		 * it until the half-hour sweep writes it off.
		 *
		 * The queue has its own retry now: a transient failure re-queues the
		 * row with its credit and the next drain picks it up. Retrying inside
		 * the request as well is the same work done in the one place it cannot
		 * afford to be slow, so one image is one attempt and one timeout.
		 */
		$result = self::generate_from_data( $payload['data'], self::PROMPT, false );

		if ( is_wp_error( $result ) ) {
			/*
			 * A cloud that was busy or briefly down is not the same as a cloud
			 * that refused. `clara_audit_cloud_unavailable` covers a connection
			 * failure, a 5xx and a 429 — all of which say "later", so the row
			 * goes back on the queue with its credit still committed to it
			 * rather than being written off and refunded.
			 */
			if ( 'clara_audit_cloud_unavailable' === $result->get_error_code() ) {
				return self::retry_later( $attachment_id, $result->get_error_message() );
			}

			self::fail( $attachment_id, $result->get_error_message() );

			return false;
		}

		$alt = trim( (string) $result );

		if ( '' === $alt ) {
			self::fail( $attachment_id, __( 'The model did not describe this image.', 'clara-accessibility-audit-ai-alt-text' ) );

			return false;
		}

		$previous = Clara_Audit_Alt_Text_Repository::alt_text( $attachment_id );

		Clara_Audit_Alt_Text_Repository::set_alt_text( $attachment_id, $alt );

		Clara_Audit_Alt_Text_Repository::save_job(
			$attachment_id,
			array(
				'status'       => Clara_Audit_Alt_Text_Repository::STATUS_PROCESSED,
				'message'      => '',
				'old_alt'      => $previous,
				'new_alt'      => $alt,
				'generated_at' => current_time( 'mysql', true ),
			)
		);

		return true;
	}

	/**
	 * Save alt text a merchant typed themselves.
	 *
	 * Free: no model was asked anything. It still records the previous value,
	 * so the history is complete rather than only covering generated text.
	 *
	 * @param int    $attachment_id Attachment.
	 * @param string $alt           New alt text.
	 * @return array|WP_Error
	 */
	public static function update( $attachment_id, $alt ) {
		$attachment_id = (int) $attachment_id;

		if ( ! Clara_Audit_Alt_Text_Repository::is_image( $attachment_id ) ) {
			return new WP_Error(
				'clara_audit_not_an_image',
				__( 'That is not an image in this site’s Media Library.', 'clara-accessibility-audit-ai-alt-text' ),
				array( 'status' => 404 )
			);
		}

		$alt      = sanitize_text_field( (string) $alt );
		$previous = Clara_Audit_Alt_Text_Repository::alt_text( $attachment_id );

		Clara_Audit_Alt_Text_Repository::set_alt_text( $attachment_id, $alt );

		Clara_Audit_Alt_Text_Repository::save_job(
			$attachment_id,
			array(
				'status'  => Clara_Audit_Alt_Text_Repository::STATUS_PROCESSED,
				'message' => '',
				'old_alt' => $previous,
				'new_alt' => $alt,
			)
		);

		return array(
			'id'       => $attachment_id,
			'alt_text' => $alt,
		);
	}

	/**
	 * Reclaim credits from work that was charged for and never finished.
	 *
	 * A row is marked queued and paid for, then something kills the process
	 * before it finishes — a timeout, a deploy, a host restart. Without this the
	 * merchant has paid for nothing and the row sits in flight for ever,
	 * blocking a retry (re-queuing in-flight work is free, so it is also
	 * refused).
	 *
	 * Lazily, on a merchant request, rather than on a schedule: this is how the
	 * Shopify app does it too (`markStuckQueuedImages()` at the top of
	 * `generateAltText()`), and it suits a site whose cron only fires when
	 * somebody visits.
	 *
	 * Best effort. A sweep must never be the reason a generate request fails —
	 * the merchant would then be unable to use the feature *because* they are
	 * owed credits.
	 *
	 * @return array {swept, refunded}
	 */
	public static function sweep() {
		$swept    = 0;
		$refunded = 0;

		$period = current_time( 'Y-m' );

		foreach ( Clara_Audit_Alt_Text_Repository::stuck( self::STUCK_AFTER, self::SWEEP_LIMIT ) as $row ) {
			$id = (int) $row['attachment_id'];

			/*
			 * A spend from an earlier month has already been made whole: the
			 * ledger refills to the full allowance when the period rolls over,
			 * regardless of what was spent. Refunding it now would hand out a
			 * credit twice — once by the refill, once by us.
			 */
			$charged_this_period = ! empty( $row['updated_at'] )
				&& substr( (string) $row['updated_at'], 0, 7 ) === $period;

			Clara_Audit_Alt_Text_Repository::save_job(
				$id,
				array(
					'status'  => Clara_Audit_Alt_Text_Repository::STATUS_FAILED,
					'message' => $charged_this_period && ! empty( $row['charged'] )
						? __( 'This image was left unfinished and its credit has been returned.', 'clara-accessibility-audit-ai-alt-text' )
						: __( 'This image was left unfinished. Try it again.', 'clara-accessibility-audit-ai-alt-text' ),
					'charged' => 0,
				)
			);

			++$swept;

			/*
			 * `charged` is what stops a credit coming back twice. A row the
			 * sweep already settled is marked 0, so a second sweep over the same
			 * row writes the status again and returns nothing.
			 */
			if ( ! empty( $row['charged'] ) && $charged_this_period ) {
				Clara_Audit_Credits::refund( Clara_Audit_Plans::ALT_TEXT_CREDIT_COST );

				++$refunded;
			}
		}

		return array(
			'swept'    => $swept,
			'refunded' => $refunded,
		);
	}

	/**
	 * Ask the cloud to describe an image.
	 *
	 * The request and response shapes are the service's: it takes
	 * `{ imageData, prompt }` and answers with `result.altText`.
	 *
	 * @param string $image_data Base64 image data, without the data: prefix.
	 * @param string $prompt     What to ask for.
	 * @return string|WP_Error The alt text.
	 */
	public static function generate_from_data( $image_data, $prompt, $retry = true ) {
		$image_data = (string) $image_data;

		if ( '' === $image_data ) {
			return new WP_Error( 'clara_audit_no_image_data', __( 'No image was sent.', 'clara-accessibility-audit-ai-alt-text' ) );
		}

		if ( strlen( $image_data ) > self::MAX_IMAGE_BASE64 ) {
			return new WP_Error(
				'clara_audit_image_too_large',
				__( 'That image is too large to describe.', 'clara-accessibility-audit-ai-alt-text' )
			);
		}

		$response = Clara_Audit_Cloud_Client::post(
			self::GENERATE_PATH,
			array(
				'imageData' => $image_data,
				'prompt'    => (string) $prompt,
			),
			array(
				'timeout' => Clara_Audit_Cloud_Client::LONG_TIMEOUT,
				'retry'   => (bool) $retry,
			)
		);

		if ( is_wp_error( $response ) ) {
			return $response;
		}

		$alt = isset( $response['altText'] ) ? trim( (string) $response['altText'] ) : '';

		if ( '' === $alt ) {
			return new WP_Error(
				'clara_audit_alt_text_empty',
				isset( $response['reason'] )
					? (string) $response['reason']
					: __( 'Accessify could not describe that image.', 'clara-accessibility-audit-ai-alt-text' )
			);
		}

		return $alt;
	}

	/**
	 * Read an attachment off disk as base64, small enough to send.
	 *
	 * WordPress has already made smaller copies of every image it processed, so
	 * one of those is used rather than the original. A 12 megapixel photo
	 * straight off a phone is several megabytes; the `medium` copy is tens of
	 * kilobytes and tells the model exactly as much.
	 *
	 * @param int $attachment_id Attachment.
	 * @return array|WP_Error {data, path, size}
	 */
	public static function image_payload( $attachment_id ) {
		$path = self::best_file( (int) $attachment_id );

		if ( is_wp_error( $path ) ) {
			return $path;
		}

		$bytes = file_get_contents( $path ); // phpcs:ignore WordPress.WP.AlternativeFunctions

		if ( false === $bytes || '' === $bytes ) {
			return new WP_Error(
				'clara_audit_image_unreadable',
				__( 'This image could not be read from disk.', 'clara-accessibility-audit-ai-alt-text' )
			);
		}

		$encoded = base64_encode( $bytes ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions

		if ( strlen( $encoded ) > self::MAX_IMAGE_BASE64 ) {
			return new WP_Error(
				'clara_audit_image_too_large',
				__( 'This image is too large to describe. Regenerate its thumbnails and try again.', 'clara-accessibility-audit-ai-alt-text' )
			);
		}

		return array(
			'data' => $encoded,
			'path' => $path,
			'size' => strlen( $bytes ),
		);
	}

	/**
	 * The smallest generated copy that is still worth describing.
	 *
	 * @param int $attachment_id Attachment.
	 * @return string|WP_Error Absolute path.
	 */
	private static function best_file( $attachment_id ) {
		$original = get_attached_file( $attachment_id );

		if ( ! $original || ! file_exists( $original ) ) {
			return new WP_Error(
				'clara_audit_image_missing',
				__( 'This image’s file is missing from the uploads folder.', 'clara-accessibility-audit-ai-alt-text' )
			);
		}

		$meta = wp_get_attachment_metadata( $attachment_id );
		$dir  = dirname( $original );

		/*
		 * Biggest first among the small sizes: a 150px thumbnail is usually a
		 * centre crop, which can cut the subject out of the picture entirely.
		 */
		foreach ( array( 'large', 'medium_large', 'medium' ) as $size ) {
			if ( empty( $meta['sizes'][ $size ]['file'] ) ) {
				continue;
			}

			$candidate = $dir . '/' . $meta['sizes'][ $size ]['file'];

			if ( file_exists( $candidate ) ) {
				return $candidate;
			}
		}

		return $original;
	}

	/**
	 * Mark a row failed and give the credit back.
	 *
	 * @param int    $attachment_id Attachment.
	 * @param string $message       Why.
	 * @return void
	 */
	/**
	 * Put a row back on the queue after a transient failure.
	 *
	 * The credit stays committed to this image: it has not been spent on work
	 * that happened, but it has been reserved for work that is still going to
	 * happen, and refunding then re-charging on the retry would double the
	 * option writes and let another caller spend the credit in between.
	 *
	 * @param int    $attachment_id Attachment.
	 * @param string $message       What went wrong, for the badge.
	 * @return bool Always false — nothing was produced this time round.
	 */
	private static function retry_later( $attachment_id, $message ) {
		$job      = Clara_Audit_Alt_Text_Repository::job( $attachment_id );
		$attempts = $job && isset( $job['attempts'] ) ? (int) $job['attempts'] : 0;
		++$attempts;

		if ( $attempts >= self::MAX_ATTEMPTS ) {
			// Three failures in a row is not a blip. Give up honestly, refund,
			// and let the merchant see why rather than leaving a row that
			// never settles.
			self::fail( $attachment_id, $message );

			return false;
		}

		Clara_Audit_Alt_Text_Repository::save_job(
			$attachment_id,
			array(
				'status'   => Clara_Audit_Alt_Text_Repository::STATUS_QUEUED,
				'message'  => $message,
				'attempts' => $attempts,
			)
		);

		self::schedule();

		return false;
	}

	private static function fail( $attachment_id, $message ) {
		$job = Clara_Audit_Alt_Text_Repository::job( $attachment_id );

		Clara_Audit_Alt_Text_Repository::save_job(
			$attachment_id,
			array(
				'status'  => Clara_Audit_Alt_Text_Repository::STATUS_FAILED,
				'message' => (string) $message,
				'charged' => 0,
			)
		);

		// A merchant must not pay for work that did not happen.
		if ( $job && ! empty( $job['charged'] ) ) {
			Clara_Audit_Credits::refund( Clara_Audit_Plans::ALT_TEXT_CREDIT_COST );
		}
	}

	/**
	 * Ask WordPress to drain the queue shortly, if it is not already going to.
	 *
	 * @return void
	 */
	private static function schedule() {
		if ( ! wp_next_scheduled( self::CRON_HOOK ) ) {
			wp_schedule_single_event( time() + 30, self::CRON_HOOK );
		}
	}
}
