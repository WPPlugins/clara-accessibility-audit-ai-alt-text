<?php
/**
 * Admin REST endpoints.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * The routes the admin app reads and writes through.
 *
 * These stand in for the Shopify app's Inertia controllers: a GET returns the
 * props a screen renders from, a POST saves it. They live under an `/admin/`
 * prefix; this plugin registers no public routes at all.
 *
 * Every route is gated on `manage_options`. The nonce is checked by WordPress
 * itself — cookie-authenticated REST requests are rejected before reaching a
 * callback unless they carry a valid `X-WP-Nonce`.
 */
class Clara_Audit_Rest_Admin {

	/**
	 * The option uninstall.php reads before it deletes anything.
	 */
	const OPTION_REMOVE_DATA = 'clara_audit_remove_data_on_uninstall';

	/**
	 * Register the routes.
	 *
	 * @return void
	 */
	public static function register_routes() {
		/*
		 * Every route spells out its own methods and permission_callback.
		 *
		 * They used to be merged in from two shared arrays, $readable and
		 * $writable. The effect was the same — every route was gated on
		 * can_manage() — but a reviewer reading a register_rest_route() call,
		 * or a scanner parsing one, could not see the callback without
		 * following the array_merge() back to the top of the function. The
		 * wordpress.org review flagged all of them twice. Written out, each call
		 * can be checked on its own, and suite-admin checks the source the same
		 * way the review does.
		 */
		$namespace = CLARA_AUDIT_REST_NAMESPACE;

		register_rest_route(
			$namespace,
			'/admin/dashboard',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'dashboard' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
			)
		);

		/* Audits. */
		register_rest_route(
			$namespace,
			'/admin/audit',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'audit_page' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
			)
		);

		register_rest_route(
			$namespace,
			'/admin/audit/run',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'run_audit' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
			)
		);

		register_rest_route(
			$namespace,
			'/admin/audit/reports',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'audit_reports' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
			)
		);

		register_rest_route(
			$namespace,
			'/admin/audit/reports/delete',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'delete_audit_reports' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
				'args'                => array(
					'ids' => array(
						'type'  => 'array',
						'items' => array( 'type' => 'integer' ),
					),
					'all' => array( 'type' => 'boolean' ),
				),
			)
		);

		/*
		 * One report, addressed by a query parameter rather than a path segment.
		 *
		 * A path route would be the natural REST shape, but endpoint URLs are
		 * published to the app as finished strings — and on a site with plain
		 * permalinks that string is
		 * `?rest_route=/clara-audit/v1/admin/audit/report`. Appending `/42` to
		 * that produces nonsense; a parameter appends cleanly to both spellings.
		 */
		register_rest_route(
			$namespace,
			'/admin/audit/report',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'audit_report' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
				'args'                => array(
					'id' => array(
						'type'     => 'integer',
						'required' => true,
					),
				),
			)
		);

		register_rest_route(
			$namespace,
			'/admin/store-resources',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'store_resources' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
			)
		);

		/* Alt text. */
		register_rest_route(
			$namespace,
			'/admin/alt-tags',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'alt_tags_page' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
			)
		);

		register_rest_route(
			$namespace,
			'/admin/alt-tags/images',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'alt_tag_images' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
			)
		);

		register_rest_route(
			$namespace,
			'/admin/alt-tags/usage',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'alt_tag_usage' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
			)
		);

		register_rest_route(
			$namespace,
			'/admin/alt-tags/generate',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'generate_alt_tags' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
			)
		);

		/*
		 * The screen polls this while work is outstanding, which is what
		 * actually moves the queue on most WordPress sites: WP-Cron only fires
		 * when somebody visits, and plenty of hosts disable it entirely. The
		 * cron event is the backstop for a merchant who closes the tab.
		 */
		register_rest_route(
			$namespace,
			'/admin/alt-tags/process',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'process_alt_tags' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
			)
		);

		register_rest_route(
			$namespace,
			'/admin/alt-tags/update',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'update_alt_tag' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
			)
		);

		/* Licence. */
		register_rest_route(
			$namespace,
			'/admin/license',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( __CLASS__, 'get_license' ),
					'permission_callback' => array( __CLASS__, 'can_manage' ),
				),
				array(
					'methods'             => WP_REST_Server::CREATABLE,
					'callback'            => array( __CLASS__, 'save_license' ),
					'permission_callback' => array( __CLASS__, 'can_manage' ),
				),
			)
		);

		/*
		 * What happens to this site's data if the plugin is deleted.
		 *
		 * uninstall.php reads the option this writes. Without somewhere to set
		 * it the answer would always be "keep everything", which is a safe
		 * default but leaves a merchant who wants a clean removal editing the
		 * database by hand.
		 */
		register_rest_route(
			$namespace,
			'/admin/data-removal',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'save_data_removal' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
				'args'                => array(
					'enabled' => array(
						'type'     => 'boolean',
						'required' => true,
					),
				),
			)
		);

	}

	/**
	 * Permission callback for every admin route.
	 *
	 * @return bool
	 */
	public static function can_manage() {
		return current_user_can( 'manage_options' );
	}

	/**
	 * Props for the dashboard screen.
	 *
	 * The two things this plugin does, at a glance: what the last audit found
	 * and how much of the Media Library still has no alt text — plus the credit
	 * balance both draw on.
	 *
	 * @return WP_REST_Response
	 */
	public static function dashboard() {
		$credits = Clara_Audit_Credits::state();
		$audits  = Clara_Audit_Audit_Service::history( array( 'per_page' => 1 ) );
		$images  = Clara_Audit_Alt_Text_Repository::counts();

		return self::props(
			array(
				'audits'         => array(
					'total'  => (int) $audits['total'],
					'latest' => isset( $audits['data'][0] ) ? $audits['data'][0] : null,
				),
				'images'         => array(
					'total'     => (int) $images['total_images'],
					'missing'   => (int) $images['missing_alt_tags'],
					'described' => (int) $images['processed_images'],
				),
				'credits'        => array(
					'remaining' => (int) $credits['remaining'],
					'allowance' => (int) $credits['allowance'],
					'unlimited' => Clara_Audit_Credits::unmetered(),
				),
				'pricingVisible' => Clara_Audit_Plans::pricing_visible(),
				'siteDomain'     => Clara_Audit_Identity::domain(),
			)
		);
	}

	/**
	 * Plan and credit information, in the shape the Audit and Alt Text screens
	 * read.
	 *
	 * Credits are the only limit in this plugin, and they meter the two remote
	 * services it uses — audits and AI descriptions — not anything the plugin
	 * itself does on the site.
	 *
	 * @return array
	 */
	private static function plan_detail() {
		$plan    = Clara_Audit_Plan::summary();
		$credits = Clara_Audit_Credits::state();

		return array(
			'status' => 'success',
			'data'   => array(
				'current_plan'                  => $plan['plan_name'],
				'plan_interval'                 => $plan['interval'],
				'shopify_plan'                  => '',

				// Credits are the real gate on alt text and audits — see
				// Clara_Audit_Capabilities.
				'daily_quota_remaining'         => 0,
				'monthly_quota_remaining'       => $credits['remaining'],
				'available_credits'             => $credits['remaining'],
				'onetime_credits'               => 0,
				'daily_quota'                   => 0,
				'monthly_quota'                 => $credits['allowance'],
				'free_credits'                  => $plan['is_paid'] ? 0 : $credits['remaining'],
			),
		);
	}

	/**
	 * Props for the Audit screen.
	 *
	 * @return WP_REST_Response
	 */
	public static function audit_page() {
		return self::props(
			array(
				'planDetail' => self::plan_detail(),
				'resources'  => Clara_Audit_Audit_Service::auditable_urls(),
			)
		);
	}

	/**
	 * Run an audit.
	 *
	 * @param WP_REST_Request $request Incoming request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function run_audit( WP_REST_Request $request ) {
		$body   = self::body( $request );
		$result = Clara_Audit_Audit_Service::run( isset( $body['url'] ) ? $body['url'] : '' );

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		// `success` and `report` are the shape the ported Audit screen reads
		// back from the audit API, kept so the page needs no reshaping.
		return new WP_REST_Response(
			array(
				'success' => true,
				'report'  => $result['report'],
				'id'      => $result['id'],
				'credits' => $result['credits'],
			),
			200
		);
	}

	/**
	 * A page of stored audit reports.
	 *
	 * @param WP_REST_Request $request Incoming request.
	 * @return WP_REST_Response
	 */
	public static function audit_reports( WP_REST_Request $request ) {
		$filters = array(
			'q'     => (string) $request->get_param( 'q' ),
			'score' => (string) $request->get_param( 'score' ),
			'from'  => (string) $request->get_param( 'from' ),
			'to'    => (string) $request->get_param( 'to' ),
		);

		return self::props(
			array(
				'reports'     => Clara_Audit_Audit_Service::history(
					array_merge( $filters, array( 'page' => (int) $request->get_param( 'page' ) ?: 1 ) )
				),
				'filters'     => $filters,
				'planDetail'  => self::plan_detail(),
				'initialView' => 'audit' === $request->get_param( 'view' ) ? 'audit' : 'list',
				'resources'   => Clara_Audit_Audit_Service::auditable_urls(),
			)
		);
	}

	/**
	 * One stored report.
	 *
	 * @param WP_REST_Request $request Incoming request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function audit_report( WP_REST_Request $request ) {
		$report = Clara_Audit_Audit_Service::get( (int) $request->get_param( 'id' ) );

		if ( null === $report ) {
			return new WP_Error( 'clara_audit_report_not_found', __( 'That report no longer exists.', 'clara-accessibility-audit-ai-alt-text' ), array( 'status' => 404 ) );
		}

		return new WP_REST_Response( $report, 200 );
	}

	/**
	 * Pages on this site that can be audited.
	 *
	 * @return WP_REST_Response
	 */
	public static function store_resources( WP_REST_Request $request ) {
		return new WP_REST_Response(
			Clara_Audit_Audit_Service::auditable_urls( 50, (string) $request->get_param( 'search' ) ),
			200
		);
	}

	/**
	 * Delete stored audit reports.
	 *
	 * @param WP_REST_Request $request Incoming request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function delete_audit_reports( WP_REST_Request $request ) {
		$body = self::body( $request );

		$ids = isset( $body['ids'] ) && is_array( $body['ids'] ) ? $body['ids'] : array();
		$all = ! empty( $body['all'] );

		// Refusing an empty request is the point: a "delete" that names nothing
		// and means everything is how a merchant loses a year of reports to a
		// mis-click.
		if ( ! $all && ! $ids ) {
			return new WP_Error(
				'clara_audit_no_reports',
				__( 'Select at least one report to delete.', 'clara-accessibility-audit-ai-alt-text' ),
				array( 'status' => 422 )
			);
		}

		$removed = Clara_Audit_Audit_Service::delete( $ids, $all );

		return new WP_REST_Response(
			array(
				'status'  => 'success',
				'message' => sprintf(
					/* translators: %d: number of reports. */
					_n( '%d report deleted.', '%d reports deleted.', $removed, 'clara-accessibility-audit-ai-alt-text' ),
					$removed
				),
				'data'    => array( 'deleted' => $removed ),
			),
			200
		);
	}

	/**
	 * The alt-text screen's initial props.
	 *
	 * @return WP_REST_Response
	 */
	public static function alt_tags_page() {
		$credits = Clara_Audit_Credits::state();

		return self::props(
			array(
				'planDetail'  => self::plan_detail(),

				// The Shopify screen hides its promotional banner when this is
				// non-zero. Here it is simply what is left this month.
				'freeCredits' => $credits['remaining'],
				'usage'       => self::usage_summary(),
			)
		);
	}

	/**
	 * A page of Media Library images.
	 *
	 * @param WP_REST_Request $request Incoming request.
	 * @return WP_REST_Response
	 */
	public static function alt_tag_images( WP_REST_Request $request ) {
		$images = Clara_Audit_Alt_Text_Repository::images(
			array(
				'page'     => (int) $request->get_param( 'page' ) ?: 1,
				'per_page' => (int) $request->get_param( 'per_page' ) ?: 25,
				'status'   => (string) $request->get_param( 'status' ),
				'query'    => (string) $request->get_param( 'query' ),
			)
		);

		// `status`/`data` is the envelope the ported screen unwraps, and the
		// paginator shape inside it is what its pager reads.
		return new WP_REST_Response(
			array(
				'status'  => 'success',
				'message' => __( 'Images fetched successfully.', 'clara-accessibility-audit-ai-alt-text' ),
				'data'    => $images,
			),
			200
		);
	}

	/**
	 * The counts behind the summary cards.
	 *
	 * @return WP_REST_Response
	 */
	public static function alt_tag_usage() {
		return new WP_REST_Response(
			array(
				'status'  => 'success',
				'message' => __( 'Usage summary fetched successfully.', 'clara-accessibility-audit-ai-alt-text' ),
				'data'    => self::usage_summary(),
			),
			200
		);
	}

	/**
	 * Queue images for generation.
	 *
	 * @param WP_REST_Request $request Incoming request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function generate_alt_tags( WP_REST_Request $request ) {
		$body = self::body( $request );

		/*
		 * Replacing existing alt text is something a merchant asks for one row
		 * at a time, with the Regenerate action. It is never what "select all"
		 * means, so `force` is refused alongside `select_all` rather than
		 * quietly winning — the combination would charge for and overwrite an
		 * entire Media Library from one click.
		 */
		$force = ! empty( $body['force'] ) && empty( $body['select_all'] );

		if ( ! empty( $body['select_all'] ) ) {
			/*
			 * "Select all across pages" is resolved here rather than in the
			 * browser: the screen holds one page of ids and the merchant means
			 * every image matching the current tab. Resolved under the same
			 * cap the queue applies, so a library of thousands is worked
			 * through over several presses instead of one request that dies
			 * halfway with the credits already spent.
			 */
			$ids = Clara_Audit_Alt_Text_Repository::ids(
				isset( $body['status'] ) ? (string) $body['status'] : '',
				isset( $body['query'] ) ? (string) $body['query'] : '',
				Clara_Audit_Alt_Text_Service::MAX_BATCH,
				// Select-all means "everything that still needs doing". The
				// service skips described images anyway; excluding them from
				// the id list too means the cap is spent on work, not on
				// images that will be skipped a moment later.
				true
			);
		} else {
			$ids = isset( $body['ids'] ) && is_array( $body['ids'] ) ? $body['ids'] : array();
		}

		$result = Clara_Audit_Alt_Text_Service::queue( $ids, $force );

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		$message = sprintf(
			/* translators: %d: number of images. */
			_n( '%d image queued. Generating now…', '%d images queued. Generating now…', $result['queued'], 'clara-accessibility-audit-ai-alt-text' ),
			$result['queued']
		);

		// Say what was left alone, or a merchant who selected 150 and saw "12
		// images queued" has no way to find out what happened to the other 138.
		if ( ! empty( $result['described'] ) ) {
			$message .= ' ' . sprintf(
				/* translators: %d: number of images. */
				_n(
					'%d already had alt text and was left as it is.',
					'%d already had alt text and were left as they are.',
					$result['described'],
					'clara-accessibility-audit-ai-alt-text'
				),
				$result['described']
			);
		}

		return new WP_REST_Response(
			array(
				'status'  => 'success',
				'message' => $message,
				'data'    => array_merge( $result, array( 'usage' => self::usage_summary() ) ),
			),
			202
		);
	}

	/**
	 * Do a slice of the queued work.
	 *
	 * @param WP_REST_Request $request Incoming request.
	 * @return WP_REST_Response
	 */
	public static function process_alt_tags( WP_REST_Request $request ) {
		$body  = self::body( $request );
		$limit = isset( $body['limit'] ) ? (int) $body['limit'] : Clara_Audit_Alt_Text_Service::DRAIN_BATCH;

		Clara_Audit_Alt_Text_Service::sweep();

		$result = Clara_Audit_Alt_Text_Service::drain( $limit );

		return new WP_REST_Response(
			array(
				'status' => 'success',
				'data'   => array_merge( $result, array( 'usage' => self::usage_summary() ) ),
			),
			200
		);
	}

	/**
	 * Save alt text a merchant typed.
	 *
	 * @param WP_REST_Request $request Incoming request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function update_alt_tag( WP_REST_Request $request ) {
		$body = self::body( $request );

		$result = Clara_Audit_Alt_Text_Service::update(
			isset( $body['id'] ) ? (int) $body['id'] : 0,
			isset( $body['alt_text'] ) ? $body['alt_text'] : ''
		);

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return new WP_REST_Response(
			array(
				'status'  => 'success',
				'message' => __( 'Alt text saved.', 'clara-accessibility-audit-ai-alt-text' ),
				'data'    => $result,
			),
			200
		);
	}

	/**
	 * The usage summary, in the shape the ported screen's cards read.
	 *
	 * @return array
	 */
	private static function usage_summary() {
		$plan    = Clara_Audit_Plan::summary();
		$credits = Clara_Audit_Credits::state();

		return array_merge(
			Clara_Audit_Alt_Text_Repository::counts(),
			array(
				'current_plan'            => $plan['plan_name'],

				/*
				 * Shopify meters alt text daily and monthly. There is no daily
				 * bucket here — a credit is a credit — so the daily figures
				 * mirror the monthly ones rather than reporting a nought the
				 * card would render as "0 / 0".
				 */
				'daily_quota'             => $credits['allowance'],
				'daily_quota_remaining'   => $credits['remaining'],
				'monthly_quota'           => $credits['allowance'],
				'monthly_quota_remaining' => $credits['remaining'],
				'available_credits'       => $credits['remaining'],
			)
		);
	}

	/**
	 * The licence state, refreshed if stale.
	 *
	 * The key itself is never returned — only enough of it to recognise, so a
	 * browser session or a screenshot cannot leak a licence that works on other
	 * sites.
	 *
	 * @return WP_REST_Response
	 */
	public static function get_license() {
		$state = Clara_Audit_License_Service::refresh();

		return self::props(
			array(
				'license'    => self::shape_license( $state ),
				'plan'       => Clara_Audit_Plan::summary(),
				'plans'      => array_values( Clara_Audit_Plans::all() ),
				'planDetail' => self::plan_detail(),

				/*
				 * Built here rather than in the app: the site URL is the thing
				 * a licence binds to, and PHP is the only side that knows it
				 * for certain — window.location in wp-admin can be an alias,
				 * a staging domain, or behind a reverse proxy.
				 */
				'purchaseUrl' => add_query_arg(
					array( 'site' => rawurlencode( Clara_Audit_Identity::backend_url() ) ),
					CLARA_AUDIT_PRICING_URL
				),
				'accountUrl'  => CLARA_AUDIT_ACCOUNT_URL,

				'removeDataOnUninstall' => (bool) get_option( self::OPTION_REMOVE_DATA ),
			)
		);
	}

	/**
	 * Choose what deleting the plugin does to this site's data.
	 *
	 * @param WP_REST_Request $request Incoming request.
	 * @return WP_REST_Response
	 */
	public static function save_data_removal( WP_REST_Request $request ) {
		$body    = self::body( $request );
		$enabled = ! empty( $body['enabled'] );

		/*
		 * Stored with autoload off: it is read exactly once, by uninstall.php,
		 * and there is no reason for it to sit in memory on every page load of
		 * every request for the life of the install.
		 */
		update_option( self::OPTION_REMOVE_DATA, $enabled ? 1 : 0, false );

		return self::saved(
			$enabled
				? __( 'Your settings, audit reports and alt-text history will be deleted if you delete the plugin.', 'clara-accessibility-audit-ai-alt-text' )
				: __( 'Your settings, audit reports and alt-text history will be kept if you delete the plugin.', 'clara-accessibility-audit-ai-alt-text' )
		);
	}

	/**
	 * Activate or remove a licence key.
	 *
	 * @param WP_REST_Request $request Incoming request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function save_license( WP_REST_Request $request ) {
		$body   = self::body( $request );
		$action = isset( $body['action'] ) ? $body['action'] : 'activate';

		if ( 'deactivate' === $action ) {
			Clara_Audit_License_Service::deactivate();

			return self::saved( __( 'Licence removed from this site.', 'clara-accessibility-audit-ai-alt-text' ) );
		}

		$result = Clara_Audit_License_Service::activate( isset( $body['key'] ) ? $body['key'] : '' );

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return new WP_REST_Response(
			array(
				'status'  => 'success',
				'message' => __( 'Licence activated.', 'clara-accessibility-audit-ai-alt-text' ),
				'props'   => array(
					'license' => self::shape_license( $result ),
					'plan'    => Clara_Audit_Plan::summary(),
				),
			),
			200
		);
	}

	/**
	 * The licence record, minus the key.
	 *
	 * @param array $state Stored licence record.
	 * @return array
	 */
	private static function shape_license( array $state ) {
		$key = (string) $state['key'];

		return array(
			'connected'  => '' !== $key,
			'valid'      => (bool) $state['valid'],
			'masked_key' => '' === $key ? '' : str_repeat( '•', max( 0, strlen( $key ) - 4 ) ) . substr( $key, -4 ),
			'plan_id'    => $state['plan_id'],
			'expires_at' => $state['expires_at'],
			'sites'      => $state['sites'],
			'message'    => $state['message'],
			'last_error' => $state['last_error'],
		);
	}

	/**
	 * The request body as an array.
	 *
	 * @param WP_REST_Request $request Incoming request.
	 * @return array
	 */
	private static function body( WP_REST_Request $request ) {
		$body = $request->get_json_params();

		if ( ! is_array( $body ) ) {
			$body = $request->get_params();
		}

		return is_array( $body ) ? $body : array();
	}

	/**
	 * A props response, in the envelope the admin app's shim expects.
	 *
	 * @param array $props Screen props.
	 * @return WP_REST_Response
	 */
	private static function props( array $props ) {
		return new WP_REST_Response( array( 'props' => $props ), 200 );
	}

	/**
	 * A save response.
	 *
	 * The shape mirrors Laravel's redirect-back-with-flash, which is what the
	 * ported pages read as `page.props.flash.message`.
	 *
	 * @param string $message Message for the merchant.
	 * @return WP_REST_Response
	 */
	private static function saved( $message ) {
		return new WP_REST_Response(
			array(
				'status'  => 'success',
				'message' => $message,
			),
			200
		);
	}
}
