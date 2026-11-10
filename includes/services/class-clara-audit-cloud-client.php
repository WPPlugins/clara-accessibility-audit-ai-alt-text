<?php
/**
 * HTTP client for accessify.app.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Every call that leaves the merchant's server goes through here.
 *
 * One place so that the timeout, the retry policy, the identifying headers and
 * — most importantly — what is and is not sent are decided once. A plugin that
 * talks to an outside service has to be able to answer "what exactly do you
 * send them?", and that answer should be readable in a single file.
 *
 * What is sent: the licence key, the site's own URL, the plugin version, and
 * whatever the calling feature needs (an image, a page URL). Never post
 * content, user data, or anything from the site's database.
 */
class Clara_Audit_Cloud_Client {

	/**
	 * Seconds to wait for a normal request.
	 */
	const TIMEOUT = 20;

	/**
	 * Seconds to wait for image generation, which is slower.
	 */
	const LONG_TIMEOUT = 45;

	/**
	 * Attempts for an idempotent request that fails for a transient reason.
	 */
	const MAX_ATTEMPTS = 3;

	/**
	 * POST JSON to the cloud API.
	 *
	 * @param string $path    Path under the API root, e.g. '/api/license/validate'.
	 * @param array  $body    Request body.
	 * @param array  $options 'timeout', 'retry', 'base'.
	 * @return array|WP_Error Decoded response body.
	 */
	public static function post( $path, array $body = array(), array $options = array() ) {
		return self::request( 'POST', $path, $body, $options );
	}

	/**
	 * GET from the cloud API.
	 *
	 * @param string $path    Path under the API root.
	 * @param array  $query   Query parameters.
	 * @param array  $options 'timeout', 'retry', 'base'.
	 * @return array|WP_Error Decoded response body.
	 */
	public static function get( $path, array $query = array(), array $options = array() ) {
		$options['query'] = $query;

		return self::request( 'GET', $path, array(), $options );
	}

	/**
	 * Perform the request.
	 *
	 * @param string $method  HTTP method.
	 * @param string $path    Path under the API root.
	 * @param array  $body    Request body.
	 * @param array  $options Request options.
	 * @return array|WP_Error
	 */
	private static function request( $method, $path, array $body, array $options ) {
		$base = isset( $options['base'] ) ? $options['base'] : CLARA_AUDIT_CLOUD_API;
		$url  = untrailingslashit( $base ) . '/' . ltrim( $path, '/' );

		if ( ! empty( $options['query'] ) ) {
			$url = add_query_arg( $options['query'], $url );
		}

		$args = array(
			'method'     => $method,
			'timeout'    => isset( $options['timeout'] ) ? (int) $options['timeout'] : self::TIMEOUT,
			'sslverify'  => true,
			'user-agent' => self::user_agent(),
			'headers'    => array(
				'Accept'          => 'application/json',
				'Content-Type'    => 'application/json',

				/*
				 * Identifies the install to the cloud. The site URL is what a
				 * licence is bound to, and the site ID is what support uses
				 * to find an install — neither is secret, and neither says
				 * anything about the site's content or its visitors.
				 */
				'X-Accessify-Site'      => Clara_Audit_Identity::backend_url(),
				'X-Accessify-Widget-Id' => Clara_Audit_Identity::site_id(),
				'X-Accessify-Version'   => CLARA_AUDIT_VERSION,
			),
		);

		$key = Clara_Audit_License_Service::key();

		if ( '' !== $key ) {
			$args['headers']['X-Accessify-License'] = $key;
		}

		/*
		 * Per-request headers, for the one service that needs something the
		 * others do not. Merged last so a caller can override a default, and
		 * kept out of the shared block above so a header meant for the audit
		 * service is not sent to the licence or alt-text endpoints as well.
		 */
		if ( ! empty( $options['headers'] ) && is_array( $options['headers'] ) ) {
			$args['headers'] = array_merge( $args['headers'], $options['headers'] );
		}

		if ( 'GET' !== $method ) {
			$args['body'] = wp_json_encode( $body );
		}

		$attempts = ! empty( $options['retry'] ) ? self::MAX_ATTEMPTS : 1;
		$last     = null;

		for ( $attempt = 1; $attempt <= $attempts; $attempt++ ) {
			$response = wp_remote_request( $url, $args );

			$last = self::interpret( $response );

			if ( ! is_wp_error( $last ) ) {
				return $last;
			}

			/*
			 * Only transient failures are worth repeating. A 4xx means the
			 * request was wrong and will be wrong again; retrying it just makes
			 * the merchant wait three times as long for the same answer.
			 */
			if ( 'clara_audit_cloud_unavailable' !== $last->get_error_code() ) {
				return $last;
			}

			if ( $attempt < $attempts ) {
				/**
				 * Filter the pause before retrying a failed cloud request.
				 *
				 * This runs inside an admin request, so the total wait is worth
				 * controlling — and returning 0 keeps test suites fast.
				 *
				 * @param int $seconds Seconds to wait. Defaults to the attempt number.
				 * @param int $attempt Which attempt just failed, from 1.
				 */
				$backoff = (int) apply_filters( 'clara_audit_cloud_retry_backoff', $attempt, $attempt );

				if ( $backoff > 0 ) {
					sleep( $backoff );
				}
			}
		}

		return $last;
	}

	/**
	 * Turn an HTTP response into a decoded body or an error.
	 *
	 * @param array|WP_Error $response Result of wp_remote_request().
	 * @return array|WP_Error
	 */
	private static function interpret( $response ) {
		if ( is_wp_error( $response ) ) {
			return new WP_Error(
				'clara_audit_cloud_unavailable',
				sprintf(
					/* translators: %s: underlying error message. */
					__( 'Could not reach Accessify (%s).', 'clara-accessibility-audit-ai-alt-text' ),
					$response->get_error_message()
				)
			);
		}

		$code = (int) wp_remote_retrieve_response_code( $response );
		$body = wp_remote_retrieve_body( $response );
		$data = json_decode( is_string( $body ) ? $body : '', true );

		if ( $code >= 500 ) {
			return new WP_Error(
				'clara_audit_cloud_unavailable',
				sprintf(
					/* translators: %d: HTTP status code. */
					__( 'Accessify is temporarily unavailable (HTTP %d).', 'clara-accessibility-audit-ai-alt-text' ),
					$code
				)
			);
		}

		/*
		 * 429 is a 4xx that means the opposite of the others.
		 *
		 * Every other 4xx says the request was wrong and will be wrong again.
		 * 429 says it was fine and arrived too soon — the one 4xx that is
		 * worth repeating, and the one a busy site actually meets. Classing it
		 * with the rest meant a rate-limited batch of alt text was written off
		 * image by image, each one refunded and marked failed, when waiting
		 * would have worked.
		 */
		if ( 429 === $code ) {
			return new WP_Error(
				'clara_audit_cloud_unavailable',
				__( 'Accessify is busy right now. This will be retried.', 'clara-accessibility-audit-ai-alt-text' ),
				array( 'status' => $code )
			);
		}

		if ( $code >= 400 ) {
			$message = is_array( $data ) && ! empty( $data['message'] )
				? $data['message']
				: sprintf(
					/* translators: %d: HTTP status code. */
					__( 'Accessify refused the request (HTTP %d).', 'clara-accessibility-audit-ai-alt-text' ),
					$code
				);

			return new WP_Error( 'clara_audit_cloud_refused', $message, array( 'status' => $code, 'body' => $data ) );
		}

		if ( ! is_array( $data ) ) {
			return new WP_Error(
				'clara_audit_cloud_bad_response',
				__( 'Accessify returned a response this plugin could not read.', 'clara-accessibility-audit-ai-alt-text' )
			);
		}

		return $data;
	}

	/**
	 * How this plugin identifies itself.
	 *
	 * @return string
	 */
	private static function user_agent() {
		return 'Accessify-WordPress/' . CLARA_AUDIT_VERSION . '; ' . Clara_Audit_Identity::backend_url();
	}
}
