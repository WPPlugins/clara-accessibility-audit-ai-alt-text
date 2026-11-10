<?php
/**
 * Accessibility audits.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Runs WAVE audits and keeps their reports.
 *
 * The Shopify screen calls audit.accessify.app straight from the browser, then
 * posts the report back and asks a second endpoint to deduct credits. That
 * order means the credits are optional: anything that can open devtools can run
 * audits without paying for them, and a failed save leaves a charge with no
 * report to show for it.
 *
 * Here the whole thing happens in one server-side call — charge, audit, store,
 * return — so the charge and the report cannot come apart, and a merchant is
 * refunded if the audit fails after they were charged.
 *
 * Audits are also restricted to URLs on this site. Letting a merchant point the
 * scanner at any address on the internet turns the plugin into a way to make
 * someone else's server fetch arbitrary pages.
 */
class Clara_Audit_Audit_Service {

	/**
	 * Where the audit runs.
	 */
	const REPORT_PATH = '/api/getFullWaveReport';

	/**
	 * Audits take a while; WAVE is doing a real page load.
	 */
	const TIMEOUT = 90;

	/**
	 * Run an audit and store the result.
	 *
	 * @param string $url Page to audit.
	 * @return array|WP_Error
	 */
	public static function run( $url ) {
		$url = self::validate_url( $url );

		if ( is_wp_error( $url ) ) {
			return $url;
		}

		$cost = Clara_Audit_Plans::AUDIT_CREDIT_COST;

		if ( ! Clara_Audit_Credits::spend( $cost ) ) {
			return new WP_Error(
				'clara_audit_out_of_credits',
				sprintf(
					/* translators: 1: credits required, 2: credits remaining. */
					__( 'An audit costs %1$d credits and you have %2$d left this month. Upgrade for more.', 'clara-accessibility-audit-ai-alt-text' ),
					$cost,
					Clara_Audit_Credits::remaining()
				),
				array( 'status' => 402 )
			);
		}

		/*
		 * The audit service refuses a request with no Origin — see the note on
		 * CLARA_AUDIT_AUDIT_ORIGIN in accessify.php. Nothing sets this header on a
		 * server-to-server call, so it has to be stated.
		 */
		$response = Clara_Audit_Cloud_Client::get(
			self::REPORT_PATH,
			array( 'url' => self::fetchable_url( $url ) ),
			array(
				'base'    => CLARA_AUDIT_AUDIT_API,
				'timeout' => self::TIMEOUT,
				'headers' => array( 'Origin' => CLARA_AUDIT_AUDIT_ORIGIN ),
			)
		);

		if ( is_wp_error( $response ) || empty( $response['success'] ) ) {
			// The merchant paid for work that did not happen.
			Clara_Audit_Credits::refund( $cost );

			return is_wp_error( $response )
				? $response
				: new WP_Error( 'clara_audit_audit_failed', __( 'The audit did not complete. Try again in a moment.', 'clara-accessibility-audit-ai-alt-text' ) );
		}

		$report = isset( $response['report'] ) ? $response['report'] : array();

		/*
		 * Two different successes, and only one of them was being read.
		 *
		 * The envelope's `success` says the audit service answered. Whether it
		 * actually reached the page is `report.status.success`, and a page it
		 * could not load still comes back 200 with `success: true` and a report
		 * full of zeroes — no errors, no alerts, no contrast problems.
		 *
		 * Stored as-is, that reads as a flawless page rather than a page that
		 * was never seen, and the credits were spent on it. A site that is not
		 * public yet, one behind a login or a firewall, and a local hostname the
		 * service cannot resolve all land here.
		 */
		$status = isset( $report['status'] ) && is_array( $report['status'] ) ? $report['status'] : array();

		if ( array_key_exists( 'success', $status ) && ! $status['success'] ) {
			Clara_Audit_Credits::refund( $cost );

			$reason = isset( $status['error'] ) ? sanitize_text_field( (string) $status['error'] ) : '';

			return new WP_Error(
				'clara_audit_audit_unreachable',
				$reason
					? sprintf(
						/* translators: 1: the audited URL, 2: the reason reported by the audit service. */
						__( 'Accessify could not load %1$s to audit it (%2$s). The page has to be reachable from the public internet — a site that is still local, private, or behind a login cannot be audited. No credits were used.', 'clara-accessibility-audit-ai-alt-text' ),
						$url,
						$reason
					)
					: sprintf(
						/* translators: %s: the audited URL. */
						__( 'Accessify could not load %s to audit it. The page has to be reachable from the public internet. No credits were used.', 'clara-accessibility-audit-ai-alt-text' ),
						$url
					),
				array( 'status' => 422 )
			);
		}

		$id = self::store( $url, $report );

		return array(
			'id'      => $id,
			'url'     => $url,
			'report'  => $report,
			'credits' => Clara_Audit_Credits::state(),
		);
	}

	/**
	 * Persist a report.
	 *
	 * @param string $url    Audited URL.
	 * @param array  $report Report payload.
	 * @return int Row id, or 0 on failure.
	 */
	public static function store( $url, array $report ) {
		global $wpdb;

		$counts = self::counts( $report );
		$now    = current_time( 'mysql' );

		// phpcs:disable WordPress.DB.DirectDatabaseQuery
		$wpdb->insert(
			Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_AUDIT_REPORTS ),
			array(
				'url'            => $url,
				'report'         => wp_json_encode( $report ),
				'score'          => $counts['score'],
				'errors_count'   => $counts['errors'],
				'warnings_count' => $counts['warnings'],
				'features_count' => $counts['features'],
				'created_at'     => $now,
				'updated_at'     => $now,
			),
			array( '%s', '%s', '%d', '%d', '%d', '%d', '%s', '%s' )
		);
		// phpcs:enable

		return (int) $wpdb->insert_id;
	}

	/**
	 * A page of stored reports, in the shape the history screen reads.
	 *
	 * Mirrors Laravel's paginator, because the ported screen reads
	 * `reports.data`, `reports.current_page` and `reports.last_page`.
	 *
	 * @param array $args q, score, from, to, page, per_page.
	 * @return array
	 */
	public static function history( array $args = array() ) {
		global $wpdb;

		$args = wp_parse_args(
			$args,
			array(
				'q'        => '',
				'score'    => '',
				'from'     => '',
				'to'       => '',
				'page'     => 1,
				'per_page' => 20,
			)
		);

		$table    = Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_AUDIT_REPORTS );
		$where    = array( '1=1' );
		$bindings = array();

		if ( '' !== trim( (string) $args['q'] ) ) {
			$where[]    = 'url LIKE %s';
			$bindings[] = '%' . $wpdb->esc_like( trim( (string) $args['q'] ) ) . '%';
		}

		// Score bands, matching the Shopify controller's thresholds exactly so
		// the same report lands in the same band on both platforms.
		switch ( (string) $args['score'] ) {
			case 'high':
				$where[] = 'score > 80';
				break;
			case 'medium':
				$where[] = 'score BETWEEN 60 AND 80';
				break;
			case 'low':
				$where[] = 'score < 60 AND score IS NOT NULL';
				break;
			case 'none':
				$where[] = 'score IS NULL';
				break;
		}

		if ( '' !== (string) $args['from'] ) {
			$where[]    = 'DATE(created_at) >= %s';
			$bindings[] = gmdate( 'Y-m-d', strtotime( (string) $args['from'] ) );
		}

		if ( '' !== (string) $args['to'] ) {
			$where[]    = 'DATE(created_at) <= %s';
			$bindings[] = gmdate( 'Y-m-d', strtotime( (string) $args['to'] ) );
		}

		$clause   = implode( ' AND ', $where );
		$per_page = max( 1, min( 100, (int) $args['per_page'] ) );
		$page     = max( 1, (int) $args['page'] );
		$offset   = ( $page - 1 ) * $per_page;

		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		$count_sql = "SELECT COUNT(*) FROM {$table} WHERE {$clause}";
		$total     = (int) $wpdb->get_var( empty( $bindings ) ? $count_sql : $wpdb->prepare( $count_sql, $bindings ) );

		$rows_sql = "SELECT id, url, score, errors_count, warnings_count, features_count, created_at
			FROM {$table} WHERE {$clause}
			ORDER BY created_at DESC
			LIMIT %d OFFSET %d";

		$rows = $wpdb->get_results(
			$wpdb->prepare( $rows_sql, array_merge( $bindings, array( $per_page, $offset ) ) ),
			ARRAY_A
		);
		// phpcs:enable

		return array(
			'data'         => array_map( array( __CLASS__, 'shape_row' ), (array) $rows ),
			'current_page' => $page,
			'per_page'     => $per_page,
			'total'        => $total,
			'last_page'    => max( 1, (int) ceil( $total / $per_page ) ),
		);
	}

	/**
	 * One stored report, including its payload.
	 *
	 * @param int $id Report id.
	 * @return array|null
	 */
	public static function get( $id ) {
		global $wpdb;

		$table = Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_AUDIT_REPORTS );

		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		$row = $wpdb->get_row(
			$wpdb->prepare( "SELECT * FROM {$table} WHERE id = %d", (int) $id ),
			ARRAY_A
		);
		// phpcs:enable

		if ( ! $row ) {
			return null;
		}

		$shaped           = self::shape_row( $row );
		$shaped['report'] = json_decode( isset( $row['report'] ) ? $row['report'] : '', true );

		return $shaped;
	}

	/**
	 * Delete stored reports.
	 *
	 * Reports could be created and read and never removed. On Shopify that is
	 * the vendor's storage problem; here each one is a full WAVE payload in a
	 * longtext in the site owner's own database, growing by one per audit for
	 * ever, with no way to clear a mistaken run, a staging URL or a year of
	 * noise except phpMyAdmin. It is also the only honest answer when a report
	 * captured page content the owner would rather not keep.
	 *
	 * @param int[] $ids Report ids. Empty with $all false deletes nothing.
	 * @param bool  $all Delete every report instead.
	 * @return int Reports removed.
	 */
	public static function delete( array $ids = array(), $all = false ) {
		global $wpdb;

		$table = Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_AUDIT_REPORTS );

		if ( $all ) {
			// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
			$removed = $wpdb->query( "DELETE FROM `{$table}`" );
			// phpcs:enable

			return max( 0, (int) $removed );
		}

		$ids = array_values( array_filter( array_map( 'intval', $ids ) ) );

		if ( ! $ids ) {
			return 0;
		}

		$placeholders = implode( ', ', array_fill( 0, count( $ids ), '%d' ) );

		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter, WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		$removed = $wpdb->query(
			$wpdb->prepare( "DELETE FROM `{$table}` WHERE id IN ({$placeholders})", $ids )
		);
		// phpcs:enable

		return max( 0, (int) $removed );
	}

	/**
	 * Pages on this site that can be audited.
	 *
	 * The Shopify equivalent lists the store's own pages, products and
	 * collections so a merchant can only ever scan their own storefront. Same
	 * intent here, drawn from the site's published content.
	 *
	 * The shape is Shopify's — `{ domain, groups: [{ title, options }] }` —
	 * because it is what Polaris's grouped `Select` takes, and what the ported
	 * Audit screen reads. A flat list would mean editing that page.
	 *
	 * @param int $limit Maximum entries per group.
	 * @return array{domain:string,groups:array<int,array{title:string,options:array<int,array{label:string,value:string}>}>}
	 */
	public static function auditable_urls( $limit = 50, $search = '' ) {
		$search = trim( (string) $search );

		$groups = array(
			array(
				'title'   => __( 'Site', 'clara-accessibility-audit-ai-alt-text' ),
				'options' => array(
					array(
						'label' => __( 'Home page', 'clara-accessibility-audit-ai-alt-text' ),
						'value' => home_url( '/' ),
					),
				),
			),
		);

		$types = array(
			'page' => __( 'Pages', 'clara-accessibility-audit-ai-alt-text' ),
			'post' => __( 'Posts', 'clara-accessibility-audit-ai-alt-text' ),
		);

		if ( post_type_exists( 'product' ) ) {
			$types['product'] = __( 'Products', 'clara-accessibility-audit-ai-alt-text' );
		}

		/**
		 * Filter the post types offered in the audit target list.
		 *
		 * Pages, posts and products cover most sites, and enumerating every
		 * public post type instead would put the site's own internal types —
		 * and, on a large site, several thousand rows — into a dropdown. A site
		 * with docs, courses or events adds them here.
		 *
		 * Any URL on the site can be audited regardless: the free-text field
		 * beside the dropdown takes one directly, and `validate_url()` is what
		 * keeps that safe rather than the shortness of this list.
		 *
		 * @param array $types post type => group heading.
		 */
		$types = (array) apply_filters( 'clara_audit_auditable_post_types', $types );

		foreach ( $types as $type => $title ) {
			$query = array(
				'post_type'        => $type,
				'post_status'      => 'publish',
				'numberposts'      => (int) $limit,
				'orderby'          => 'title',
				'order'            => 'ASC',
				'suppress_filters' => false,
			);

			// Searching is what makes the cap survivable: a site with four
			// hundred pages cannot reach page 51 otherwise, and nothing tells
			// them the list stops.
			if ( '' !== $search ) {
				$query['s'] = $search;
			}

			$posts = get_posts( $query );

			$options = array();

			foreach ( $posts as $post ) {
				$permalink = get_permalink( $post );

				if ( ! $permalink ) {
					continue;
				}

				$options[] = array(
					'label' => get_the_title( $post ),
					'value' => $permalink,
				);
			}

			// An empty group renders as a heading with nothing under it, so a
			// site with no posts should simply not have a Posts group.
			if ( ! empty( $options ) ) {
				$groups[] = array(
					// Say when there is more than this. A list that silently
					// stops at fifty reads as "this site has fifty pages".
					'title'     => count( $options ) >= (int) $limit
						? sprintf(
							/* translators: 1: post type name, 2: number shown. */
							__( '%1$s (first %2$d — search to narrow)', 'clara-accessibility-audit-ai-alt-text' ),
							$title,
							(int) $limit
						)
						: $title,
					'options'   => $options,
					'truncated' => count( $options ) >= (int) $limit,
				);
			}
		}

		return array(
			'domain' => (string) wp_parse_url( home_url(), PHP_URL_HOST ),
			'groups' => $groups,
		);
	}

	/**
	 * Whether a URL belongs to this site.
	 *
	 * Auditing is a request this server makes on the merchant's behalf, so an
	 * unrestricted URL would make the plugin a way to have someone else's
	 * infrastructure fetch arbitrary pages.
	 *
	 * @param string $url Candidate URL.
	 * @return string|WP_Error The normalised URL, or an error.
	 */
	/**
	 * The address the audit service should actually fetch.
	 *
	 * Normally the page's own URL. A site the audit service cannot reach is the
	 * exception, and it is not a rare one: anything on a `.test` domain (which
	 * RFC 6761 reserves permanently — no public resolver will ever answer for
	 * it), on a private network, or behind a login is unauditable no matter how
	 * correct the plugin is. On such a site every audit comes back
	 * ERR_NAME_NOT_RESOLVED, which looks exactly like a broken integration.
	 *
	 * Setting `CLARA_AUDIT_PUBLIC_HOST` in wp-config.php to a tunnel's hostname
	 * (Herd's Expose, ngrok, Cloudflare Tunnel) sends the audit through that
	 * instead. Only the host is swapped: the path is the page's own, and the
	 * report is still stored against the site's real URL, so the history screen
	 * matches the page picker.
	 *
	 * This is deliberately not a setting in the admin. validate_url() still
	 * refuses any URL that is not this site's, so the rule that a merchant can
	 * only audit their own pages is untouched — and anyone who can edit
	 * wp-config.php could change home_url() anyway.
	 *
	 * @param string $url The page's own URL, already validated.
	 * @return string URL for the audit service to fetch.
	 */
	private static function fetchable_url( $url ) {
		$public = defined( 'CLARA_AUDIT_PUBLIC_HOST' ) ? (string) CLARA_AUDIT_PUBLIC_HOST : '';

		/**
		 * Filter the public hostname the audit service should fetch through.
		 *
		 * @param string $public Hostname, or '' to use the page's own.
		 * @param string $url    The page's own URL.
		 */
		$public = trim( (string) apply_filters( 'clara_audit_public_host', $public, $url ) );

		if ( '' === $public ) {
			return $url;
		}

		// Accept a bare host or a full origin, so either form in wp-config works.
		$host = wp_parse_url( $public, PHP_URL_HOST );
		$host = $host ? $host : preg_replace( '#^.*?://#', '', $public );
		$host = trim( (string) $host, '/' );

		if ( '' === $host ) {
			return $url;
		}

		$parts = wp_parse_url( $url );

		if ( ! is_array( $parts ) || empty( $parts['host'] ) ) {
			return $url;
		}

		// A tunnel is https; so is anything else worth reaching from outside.
		$scheme = wp_parse_url( $public, PHP_URL_SCHEME );
		$path   = isset( $parts['path'] ) ? $parts['path'] : '/';
		$query  = isset( $parts['query'] ) ? '?' . $parts['query'] : '';

		return ( $scheme ? $scheme : 'https' ) . '://' . $host . $path . $query;
	}

	private static function validate_url( $url ) {
		$url = esc_url_raw( trim( (string) $url ) );

		if ( '' === $url ) {
			return new WP_Error( 'clara_audit_audit_no_url', __( 'Choose a page to audit.', 'clara-accessibility-audit-ai-alt-text' ), array( 'status' => 400 ) );
		}

		$host = strtolower( (string) wp_parse_url( $url, PHP_URL_HOST ) );
		$site = strtolower( (string) wp_parse_url( home_url(), PHP_URL_HOST ) );

		$host = preg_replace( '/^www\./', '', $host );
		$site = preg_replace( '/^www\./', '', $site );

		if ( '' === $host || $host !== $site ) {
			return new WP_Error(
				'clara_audit_audit_foreign_url',
				__( 'You can only audit pages on this site.', 'clara-accessibility-audit-ai-alt-text' ),
				array( 'status' => 400 )
			);
		}

		return $url;
	}

	/**
	 * Pull the headline numbers out of a WAVE report.
	 *
	 * @param array $report Report payload.
	 * @return array{score:int|null,errors:int,warnings:int,features:int}
	 */
	private static function counts( array $report ) {
		$categories = isset( $report['categories'] ) && is_array( $report['categories'] ) ? $report['categories'] : array();

		$read = static function ( $key ) use ( $categories ) {
			return isset( $categories[ $key ]['count'] ) ? (int) $categories[ $key ]['count'] : 0;
		};

		/*
		 * WAVE reports the score under `statistics`; the top-level key is the
		 * fallback the Shopify controller also keeps. Reading only the latter
		 * stores NULL for every real report, which shows as an em dash in the
		 * history table and makes the high/medium/low filter match nothing — a
		 * failure that looks like "no data" rather than a bug.
		 */
		$score = null;

		if ( isset( $report['statistics']['score'] ) ) {
			$score = $report['statistics']['score'];
		} elseif ( isset( $report['score'] ) ) {
			$score = $report['score'];
		}

		if ( null !== $score ) {
			$score = max( 0, min( 100, (int) $score ) );
		}

		return array(
			'score'    => $score,
			'errors'   => $read( 'error' ),
			'warnings' => $read( 'alert' ),
			'features' => $read( 'feature' ),
		);
	}

	/**
	 * Normalise a database row for the screens.
	 *
	 * @param array $row Database row.
	 * @return array
	 */
	private static function shape_row( array $row ) {
		return array(
			'id'             => (int) $row['id'],
			'url'            => (string) $row['url'],
			'score'          => isset( $row['score'] ) && null !== $row['score'] ? (int) $row['score'] : null,
			'errors_count'   => (int) $row['errors_count'],
			'warnings_count' => (int) $row['warnings_count'],
			'features_count' => (int) $row['features_count'],
			'created_at'     => (string) $row['created_at'],
		);
	}
}
