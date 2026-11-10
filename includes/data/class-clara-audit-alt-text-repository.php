<?php
/**
 * Reads and writes for the alt-text screen.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * The Media Library, seen through the alt-text screen's eyes.
 *
 * This is where the WordPress port stops being a port. The Shopify app keeps a
 * copy of every product image in its own `images` table, synced from Shopify by
 * a background job, with the alt text written back over GraphQL — hence the
 * "Resync Images" button, and hence rows that can be out of date.
 *
 * WordPress needs none of that. The Media Library *is* the list, and
 * `_wp_attachment_image_alt` *is* the alt text: writing the meta is the update,
 * with nothing to push anywhere. So there is no sync, no copy of the library,
 * and no way for the table to drift from the truth.
 *
 * What the plugin does keep is a row per image it has worked on — queued,
 * processing, processed or failed, plus the value it replaced. That is the job
 * queue and the undo history, and it is small: one row per image a merchant
 * actually asked about, not one per image they own.
 */
class Clara_Audit_Alt_Text_Repository {

	/**
	 * Statuses, matching the Shopify app's strings exactly.
	 *
	 * The ported screen filters, labels and colours its badges by these, so a
	 * different spelling here is a blank tab there.
	 */
	const STATUS_QUEUED     = 'queued';
	const STATUS_PROCESSING = 'processing';
	const STATUS_PROCESSED  = 'processed';
	const STATUS_FAILED     = 'failed';

	/**
	 * Derived statuses. No row carries these — they describe an image the
	 * plugin has never touched, and which side of "has alt text" it falls on.
	 */
	const STATUS_NOT_QUEUED = 'not_queued';
	const STATUS_NO_ALT     = 'no_alt_text';

	/**
	 * The meta key WordPress stores alt text under.
	 */
	const ALT_META_KEY = '_wp_attachment_image_alt';

	/**
	 * Statuses that mean work is already in flight.
	 *
	 * @return string[]
	 */
	public static function in_flight() {
		return array( self::STATUS_QUEUED, self::STATUS_PROCESSING );
	}

	/**
	 * A page of Media Library images, with their alt text and job status.
	 *
	 * @param array $args 'page', 'per_page', 'status', 'query'.
	 * @return array Laravel-paginator shape, because the ported screen reads it.
	 */
	public static function images( array $args = array() ) {
		global $wpdb;

		$args = wp_parse_args(
			$args,
			array(
				'page'     => 1,
				'per_page' => 25,
				'status'   => '',
				'query'    => '',
			)
		);

		$per_page = max( 1, min( 100, (int) $args['per_page'] ) );
		$page     = max( 1, (int) $args['page'] );
		$offset   = ( $page - 1 ) * $per_page;

		list( $where, $bindings ) = self::conditions( (string) $args['status'], (string) $args['query'] );

		$jobs = Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_IMAGE_ALT );

		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		$from = "FROM {$wpdb->posts} p
			LEFT JOIN {$wpdb->postmeta} alt
				ON alt.post_id = p.ID AND alt.meta_key = '" . self::ALT_META_KEY . "'
			LEFT JOIN {$jobs} j ON j.attachment_id = p.ID
			WHERE {$where}";

		$count_sql = "SELECT COUNT(*) {$from}";
		$total     = (int) $wpdb->get_var( $wpdb->prepare( $count_sql, $bindings ) );

		/*
		 * Newest first. The Shopify app orders by `id asc`, which on a synced
		 * copy means "oldest product first" — here it would mean the images a
		 * merchant uploaded years ago, rather than the ones they just added and
		 * are most likely looking for.
		 */
		$rows_sql = "SELECT p.ID, p.post_title, p.post_parent, p.post_mime_type,
				alt.meta_value AS alt_text,
				j.status AS job_status, j.message AS job_message, j.old_alt
			{$from}
			ORDER BY p.ID DESC
			LIMIT %d OFFSET %d";

		// phpcs:ignore PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		$rows = $wpdb->get_results(
			$wpdb->prepare( $rows_sql, array_merge( $bindings, array( $per_page, $offset ) ) ),
			ARRAY_A
		);
		// phpcs:enable

		return array(
			'data'         => array_map( array( __CLASS__, 'shape' ), (array) $rows ),
			'current_page' => $page,
			'per_page'     => $per_page,
			'total'        => $total,
			'last_page'    => max( 1, (int) ceil( $total / $per_page ) ),
		);
	}

	/**
	 * Attachment ids matching a filter, for "select all across pages".
	 *
	 * `$skip_described` is what makes "select all" mean "everything that still
	 * needs doing" rather than "everything". Without it, a merchant on the All
	 * tab who presses Generate twice — which people do when a batch looks
	 * stalled — pays twice for every image and has every hand-written
	 * description replaced by a model sentence the second time.
	 *
	 * It keys off the alt text rather than off the job status, deliberately.
	 * Filtering on `j.status <> 'processed'` would miss the larger case: an
	 * image described in the block editor, or by another plugin, has no job row
	 * at all, so its status is NULL and it passes that filter. The predicate is
	 * the same one STATUS_NO_ALT already uses, negated — the alt text is the
	 * fact that matters, and where it came from is not this query's business.
	 *
	 * @param string $status         Status filter, or '' for everything.
	 * @param string $query          Search term.
	 * @param int    $limit          Maximum ids to return.
	 * @param bool   $skip_described Exclude images that already have alt text.
	 * @return int[]
	 */
	public static function ids( $status = '', $query = '', $limit = 200, $skip_described = false ) {
		global $wpdb;

		list( $where, $bindings ) = self::conditions( (string) $status, (string) $query );

		if ( $skip_described ) {
			$where .= " AND (alt.meta_value IS NULL OR TRIM(alt.meta_value) = '')";
		}

		$jobs = Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_IMAGE_ALT );

		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		$sql = "SELECT p.ID
			FROM {$wpdb->posts} p
			LEFT JOIN {$wpdb->postmeta} alt
				ON alt.post_id = p.ID AND alt.meta_key = '" . self::ALT_META_KEY . "'
			LEFT JOIN {$jobs} j ON j.attachment_id = p.ID
			WHERE {$where}
			ORDER BY p.ID DESC
			LIMIT %d";

		$rows = $wpdb->get_results(
			$wpdb->prepare( $sql, array_merge( $bindings, array( max( 1, (int) $limit ) ) ) ),
			ARRAY_A
		);
		// phpcs:enable

		return array_map(
			static function ( $row ) {
				return (int) $row['ID'];
			},
			(array) $rows
		);
	}

	/**
	 * The counts behind the summary cards and the tab labels.
	 *
	 * @return array<string,int>
	 */
	public static function counts() {
		global $wpdb;

		$jobs = Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_IMAGE_ALT );

		/*
		 * One query, not six. The Shopify service runs a separate count per
		 * status on a route the screen calls on every load and every poll;
		 * grouping in SQL asks the database to walk the table once.
		 */
		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		$sql = "SELECT
				COUNT(*) AS total_images,
				SUM(CASE WHEN alt.meta_value IS NULL OR TRIM(alt.meta_value) = '' THEN 1 ELSE 0 END) AS missing_alt_tags,
				SUM(CASE WHEN j.status = 'queued' THEN 1 ELSE 0 END) AS queued_images,
				SUM(CASE WHEN j.status = 'processing' THEN 1 ELSE 0 END) AS processing_images,
				SUM(CASE WHEN j.status = 'processed' THEN 1 ELSE 0 END) AS processed_images,
				SUM(CASE WHEN j.status = 'failed' THEN 1 ELSE 0 END) AS failed_images
			FROM {$wpdb->posts} p
			LEFT JOIN {$wpdb->postmeta} alt
				ON alt.post_id = p.ID AND alt.meta_key = '" . self::ALT_META_KEY . "'
			LEFT JOIN {$jobs} j ON j.attachment_id = p.ID
			WHERE p.post_type = 'attachment' AND p.post_mime_type LIKE 'image/%'";

		$row = $wpdb->get_row( $sql, ARRAY_A );
		// phpcs:enable

		$row = is_array( $row ) ? $row : array();

		$counts = array();

		foreach ( array( 'total_images', 'missing_alt_tags', 'queued_images', 'processing_images', 'processed_images', 'failed_images' ) as $key ) {
			$counts[ $key ] = isset( $row[ $key ] ) ? (int) $row[ $key ] : 0;
		}

		// An image with no job row has never been queued. Derived rather than
		// stored, so it cannot disagree with the rows it is derived from.
		$counts['not_queued_images'] = max(
			0,
			$counts['total_images']
				- $counts['queued_images']
				- $counts['processing_images']
				- $counts['processed_images']
				- $counts['failed_images']
		);

		return $counts;
	}

	/**
	 * The oldest rows stuck in flight.
	 *
	 * @param int $older_than Seconds a row may sit before it is written off.
	 * @param int $limit      Maximum rows to return.
	 * @return array<int,array>
	 */
	public static function stuck( $older_than, $limit = 200 ) {
		global $wpdb;

		$table  = Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_IMAGE_ALT );
		$cutoff = gmdate( 'Y-m-d H:i:s', time() - (int) $older_than );

		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		$sql = "SELECT attachment_id, status, charged, updated_at
			FROM {$table}
			WHERE status IN ('queued', 'processing')
				AND updated_at IS NOT NULL
				AND updated_at < %s
			ORDER BY updated_at ASC
			LIMIT %d";

		$rows = $wpdb->get_results( $wpdb->prepare( $sql, array( $cutoff, max( 1, (int) $limit ) ) ), ARRAY_A );
		// phpcs:enable

		return (array) $rows;
	}

	/**
	 * The next queued rows to work on, oldest first.
	 *
	 * @param int $limit How many.
	 * @return int[] Attachment ids.
	 */
	public static function next_queued( $limit = 1 ) {
		global $wpdb;

		$table = Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_IMAGE_ALT );

		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		$sql = "SELECT attachment_id FROM {$table}
			WHERE status = 'queued'
			ORDER BY updated_at ASC
			LIMIT %d";

		$rows = $wpdb->get_results( $wpdb->prepare( $sql, array( max( 1, (int) $limit ) ) ), ARRAY_A );
		// phpcs:enable

		return array_map(
			static function ( $row ) {
				return (int) $row['attachment_id'];
			},
			(array) $rows
		);
	}

	/**
	 * Take ownership of a queued row, if nobody else has.
	 *
	 * Two things drain this queue — the screen's poll and the WP-Cron backstop —
	 * and they can run at the same moment. Selecting a queued row and then
	 * marking it `processing` in a second statement lets both win: two model
	 * calls, two credits, one image.
	 *
	 * One conditional UPDATE settles it. MySQL reports how many rows it changed,
	 * and only the caller that changed one owns the work. This is the case the
	 * cache class's docblock means by "anything that must not double-count
	 * belongs in SQL".
	 *
	 * @param int $attachment_id Attachment.
	 * @return bool Whether this caller claimed it.
	 */
	public static function claim( $attachment_id ) {
		global $wpdb;

		$table = Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_IMAGE_ALT );

		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		$changed = $wpdb->query(
			$wpdb->prepare(
				"UPDATE {$table}
					SET status = %s, message = '', updated_at = %s
					WHERE attachment_id = %d AND status = %s",
				self::STATUS_PROCESSING,
				current_time( 'mysql', true ),
				(int) $attachment_id,
				self::STATUS_QUEUED
			)
		);
		// phpcs:enable

		return (int) $changed === 1;
	}

	/**
	 * One job row.
	 *
	 * @param int $attachment_id Attachment.
	 * @return array|null
	 */
	public static function job( $attachment_id ) {
		global $wpdb;

		$table = Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_IMAGE_ALT );

		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		$row = $wpdb->get_row(
			$wpdb->prepare( "SELECT * FROM {$table} WHERE attachment_id = %d", (int) $attachment_id ),
			ARRAY_A
		);
		// phpcs:enable

		return is_array( $row ) ? $row : null;
	}

	/**
	 * Forget an attachment's job row.
	 *
	 * Hooked to `delete_attachment`, because otherwise the row outlives the
	 * image for ever. That is not only untidy: a row left in `queued` for an
	 * attachment that no longer exists takes a slot in every drain, fails when
	 * `is_image()` says the file is gone, and — until the retry counter runs
	 * out — goes straight back on the queue to do it again. Deleting an image
	 * mid-batch should cost nothing, and leave nothing.
	 *
	 * A charged row that never produced anything is refunded on the way out,
	 * for the same reason `fail()` refunds: nobody pays for work that did not
	 * happen, including work that cannot happen now.
	 *
	 * @param int $attachment_id Attachment being deleted.
	 * @return void
	 */
	public static function forget( $attachment_id ) {
		global $wpdb;

		$attachment_id = (int) $attachment_id;
		$job           = self::job( $attachment_id );

		if ( ! $job ) {
			return;
		}

		if ( ! empty( $job['charged'] ) && in_array( $job['status'], self::in_flight(), true ) ) {
			Clara_Audit_Credits::refund( Clara_Audit_Plans::ALT_TEXT_CREDIT_COST );
		}

		$table = Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_IMAGE_ALT );

		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		$wpdb->query(
			$wpdb->prepare( "DELETE FROM {$table} WHERE attachment_id = %d", $attachment_id )
		);
		// phpcs:enable
	}

	/**
	 * Create or update a job row.
	 *
	 * @param int   $attachment_id Attachment.
	 * @param array $fields        Columns to set.
	 * @return void
	 */
	public static function save_job( $attachment_id, array $fields ) {
		global $wpdb;

		$table = Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_IMAGE_ALT );

		$fields['attachment_id'] = (int) $attachment_id;
		$fields['updated_at']    = current_time( 'mysql', true );

		$columns = array(
			'attachment_id' => '%d',
			'status'        => '%s',
			'message'       => '%s',
			'charged'       => '%d',
			'attempts'      => '%d',
			'old_alt'       => '%s',
			'new_alt'       => '%s',
			'generated_at'  => '%s',
			'updated_at'    => '%s',
		);

		$data   = array();
		$format = array();

		foreach ( $columns as $column => $spec ) {
			if ( array_key_exists( $column, $fields ) ) {
				$data[ $column ] = $fields[ $column ];
				$format[]        = $spec;
			}
		}

		/*
		 * One statement rather than select-then-insert-or-update: two merchants
		 * (or a cron run and a poll) can reach the same row at the same moment,
		 * and the UNIQUE key on attachment_id is what settles it.
		 */
		$names        = implode( ', ', array_keys( $data ) );
		$placeholders = implode( ', ', $format );

		$updates = array();

		foreach ( array_keys( $data ) as $column ) {
			if ( 'attachment_id' !== $column ) {
				$updates[] = "{$column} = VALUES({$column})";
			}
		}

		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter, WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		$wpdb->query(
			$wpdb->prepare(
				"INSERT INTO {$table} ({$names}) VALUES ({$placeholders})
				ON DUPLICATE KEY UPDATE " . implode( ', ', $updates ),
				array_values( $data )
			)
		);
		// phpcs:enable
	}

	/**
	 * The alt text WordPress currently holds for an attachment.
	 *
	 * @param int $attachment_id Attachment.
	 * @return string
	 */
	public static function alt_text( $attachment_id ) {
		return (string) get_post_meta( (int) $attachment_id, self::ALT_META_KEY, true );
	}

	/**
	 * Write alt text where WordPress expects it.
	 *
	 * @param int    $attachment_id Attachment.
	 * @param string $alt           New alt text.
	 * @return void
	 */
	public static function set_alt_text( $attachment_id, $alt ) {
		update_post_meta( (int) $attachment_id, self::ALT_META_KEY, sanitize_text_field( $alt ) );
	}

	/**
	 * Whether an id is an image in the Media Library.
	 *
	 * Everything that acts on an attachment checks this first: an id is a
	 * number a caller supplies, and `wp_attachment_is_image` is what stops a
	 * post, a page or someone else's upload being written to.
	 *
	 * @param int $attachment_id Attachment.
	 * @return bool
	 */
	public static function is_image( $attachment_id ) {
		$attachment_id = (int) $attachment_id;

		return $attachment_id > 0
			&& 'attachment' === get_post_type( $attachment_id )
			&& wp_attachment_is_image( $attachment_id );
	}

	/**
	 * WHERE clause and bindings for a status filter and a search term.
	 *
	 * @param string $status Status filter.
	 * @param string $query  Search term.
	 * @return array{0:string,1:array}
	 */
	private static function conditions( $status, $query ) {
		global $wpdb;

		/*
		 * The mime pattern is bound, not written into the string.
		 *
		 * A literal `%` inside a query that is later handed to
		 * `$wpdb->prepare()` is a trap: core has to guess which percent signs
		 * are placeholders and which are data. Binding it removes the guess —
		 * and is what core itself does in `wp_count_attachments()`.
		 */
		$where    = array( "p.post_type = 'attachment'", 'p.post_mime_type LIKE %s' );
		$bindings = array( 'image/%' );

		switch ( $status ) {
			case self::STATUS_QUEUED:
			case self::STATUS_PROCESSING:
			case self::STATUS_PROCESSED:
			case self::STATUS_FAILED:
				$where[]    = 'j.status = %s';
				$bindings[] = $status;
				break;

			case self::STATUS_NO_ALT:
				$where[] = "(alt.meta_value IS NULL OR TRIM(alt.meta_value) = '')";
				break;

			case self::STATUS_NOT_QUEUED:
				$where[] = 'j.status IS NULL';
				break;
		}

		$term = trim( (string) $query );

		if ( '' !== $term ) {
			$like       = '%' . $wpdb->esc_like( $term ) . '%';
			$where[]    = '(p.post_title LIKE %s OR alt.meta_value LIKE %s)';
			$bindings[] = $like;
			$bindings[] = $like;
		}

		return array( implode( ' AND ', $where ), $bindings );
	}

	/**
	 * One row, in the shape the ported screen reads.
	 *
	 * The Shopify screen reads `image.product.title` and
	 * `image.product.shopify_id` — an image there always belongs to a product.
	 * A Media Library image belongs to nothing in particular, so `product`
	 * carries the attachment's own title and the post it was uploaded to, if
	 * there is one. Keeping the key means the table markup stays a port.
	 *
	 * @param array $row Database row.
	 * @return array
	 */
	private static function shape( array $row ) {
		$id  = (int) $row['ID'];
		$alt = isset( $row['alt_text'] ) ? (string) $row['alt_text'] : '';

		$status = isset( $row['job_status'] ) && '' !== (string) $row['job_status']
			? (string) $row['job_status']
			: ( '' === trim( $alt ) ? self::STATUS_NO_ALT : self::STATUS_NOT_QUEUED );

		$parent = (int) $row['post_parent'];

		return array(
			'id'        => $id,
			'url'       => (string) wp_get_attachment_image_url( $id, 'thumbnail' ),
			'alt_text'  => $alt,
			'status'    => $status,
			'message'   => isset( $row['job_message'] ) ? (string) $row['job_message'] : '',
			'old_alt'   => isset( $row['old_alt'] ) ? (string) $row['old_alt'] : '',
			'edit_url'  => get_edit_post_link( $id, 'raw' ),
			'product'   => array(
				'title'      => (string) $row['post_title'],
				'shopify_id' => $id,
				'parent_id'  => $parent,

				// Where the image is used, when WordPress knows. An attachment
				// uploaded through the Media Library on its own has no parent,
				// and saying so is better than inventing a link.
				'parent_url' => $parent > 0 ? get_edit_post_link( $parent, 'raw' ) : null,
			),
		);
	}
}
