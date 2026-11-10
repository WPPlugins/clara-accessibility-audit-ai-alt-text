<?php
/**
 * Admin bundle enqueue and boot data.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Loads the admin app, and hands it everything it needs to start.
 *
 * The bundle is ~500KB of Polaris and React, so it is enqueued on the Clara
 * screen and nowhere else — a plugin that loads its admin bundle across all of
 * wp-admin slows down every other plugin's screens too.
 */
class Clara_Audit_Admin_Assets {

	/**
	 * Script and style handle.
	 */
	const HANDLE = 'clara-audit-admin';

	/**
	 * Hook the enqueue in.
	 *
	 * @return void
	 */
	public static function register() {
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'enqueue' ) );
	}

	/**
	 * Enqueue the bundle on our screen.
	 *
	 * @param string $hook_suffix Current admin page hook.
	 * @return void
	 */
	/**
	 * Cache-busting version for one built asset.
	 *
	 * The plugin version is the right answer on a merchant's site: it changes
	 * exactly when the files do, and every visitor gets one stable URL to cache.
	 *
	 * It is the wrong answer while the app is being worked on. `admin.js` is
	 * rebuilt many times against a single plugin version, and the URL
	 * `admin.js?ver=1.0.0` never changes — so the browser keeps serving the copy
	 * it already has and every rebuild looks like it did nothing until someone
	 * thinks to hard-refresh. That wastes far more time than it sounds like,
	 * because the symptom is indistinguishable from a change that did not work.
	 *
	 * So: the file's modification time while WP_DEBUG is on, the plugin version
	 * everywhere else. A merchant's install is unaffected.
	 *
	 * @param string $path Absolute path to the built file.
	 * @return string
	 */
	private static function asset_version( $path ) {
		if ( defined( 'WP_DEBUG' ) && WP_DEBUG ) {
			$mtime = @filemtime( $path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors

			if ( $mtime ) {
				return CLARA_AUDIT_VERSION . '.' . $mtime;
			}
		}

		return CLARA_AUDIT_VERSION;
	}

	public static function enqueue( $hook_suffix ) {
		if ( ! Clara_Audit_Admin_Menu::is_our_screen( $hook_suffix ) ) {
			return;
		}

		$script = CLARA_AUDIT_PLUGIN_DIR . 'assets/build/admin.js';

		if ( ! file_exists( $script ) ) {
			add_action( 'admin_notices', array( __CLASS__, 'missing_build_notice' ) );

			return;
		}

		wp_enqueue_script(
			self::HANDLE,
			CLARA_AUDIT_PLUGIN_URL . 'assets/build/admin.js',
			array(),
			self::asset_version( $script ),
			true
		);

		$style = CLARA_AUDIT_PLUGIN_DIR . 'assets/build/admin.css';

		if ( file_exists( $style ) ) {
			wp_enqueue_style(
				self::HANDLE,
				CLARA_AUDIT_PLUGIN_URL . 'assets/build/admin.css',
				array(),
				self::asset_version( $style )
			);
		}

		/*
		 * Printed before the bundle rather than passed through
		 * wp_localize_script, which stringifies every value — booleans would
		 * arrive as "1" and "", and the app branches on them.
		 */
		wp_add_inline_script(
			self::HANDLE,
			// Hex-escaped for the <script> element this is printed into: a value
			// containing "</script>" must not be able to close it early.
			'window.claraAuditBoot = '
				. wp_json_encode( self::boot_data(), JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT )
				. ';',
			'before'
		);
	}

	/**
	 * Everything the app needs before its first request.
	 *
	 * @return array
	 */
	private static function boot_data() {
		return array(
			/*
			 * Proves to WordPress that an admin request came from the admin
			 * deliberately. Every admin route checks this and the capability;
			 * neither alone is enough.
			 */
			'nonce'      => wp_create_nonce( 'wp_rest' ),

			'version'    => CLARA_AUDIT_VERSION,
			'siteUrl'    => Clara_Audit_Identity::backend_url(),
			'siteDomain' => Clara_Audit_Identity::domain(),
			'siteName'   => Clara_Audit_Identity::site_name(),
			'adminUrl'   => admin_url( 'admin.php?page=' . Clara_Audit_Admin_Menu::SLUG ),

			/*
			 * Finished URLs rather than a base: with plain permalinks the REST
			 * API lives at ?rest_route=/…, and a base plus a path cannot express
			 * that.
			 */
			'endpoints'  => array(
				'dashboard'       => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/dashboard' ),
				'audit'           => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/audit' ),
				'runAudit'        => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/audit/run' ),
				'auditReports'    => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/audit/reports' ),
				'auditReportDelete' => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/audit/reports/delete' ),
				'auditReport'     => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/audit/report' ),
				'storeResources'  => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/store-resources' ),
				'license'         => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/license' ),
				'altTags'         => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/alt-tags' ),
				'altTagImages'    => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/alt-tags/images' ),
				'altTagUsage'     => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/alt-tags/usage' ),
				'altTagGenerate'  => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/alt-tags/generate' ),
				'altTagProcess'   => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/alt-tags/process' ),
				'altTagUpdate'    => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/alt-tags/update' ),
				'dataRemoval'     => rest_url( CLARA_AUDIT_REST_NAMESPACE . '/admin/data-removal' ),
			),

			/*
			 * Bundles fetched on demand rather than enqueued.
			 *
			 * pdf.js is jsPDF and its autotable plugin — 850KB serving two
			 * download buttons. It is injected by src/utils/auditReportPdf.js the
			 * first time someone asks for a PDF, so the URL has to travel here;
			 * the app cannot build a plugin URL on its own.
			 */
			'assets'     => array(
				'pdf' => add_query_arg( 'ver', CLARA_AUDIT_VERSION, CLARA_AUDIT_PLUGIN_URL . 'assets/build/pdf.js' ),
			),

			'support'    => self::support_data(),

			/*
			 * Merged into every screen's props, the way Inertia shares props
			 * across pages.
			 */
			'shared'     => array(
				'siteId'           => Clara_Audit_Identity::site_id(),
				'isPro'            => Clara_Audit_Plan::is_pro(),

				/*
				 * Both derived from CLARA_AUDIT_COMPLIMENTARY_PLAN, and shared
				 * rather than per-screen because every screen has an upgrade
				 * link somewhere in it. A CTA pointing at a hidden page is
				 * worse than no CTA.
				 */
				'pricingVisible'   => Clara_Audit_Plans::pricing_visible(),
				'unlimitedCredits' => Clara_Audit_Credits::unmetered(),
			),
		);
	}

	/**
	 * What the support chat needs, and whether it runs at all.
	 *
	 * Crisp is the same inbox the Shopify and Wix apps use, so a merchant on
	 * any of the three reaches one team. It runs on this screen only — it is
	 * never enqueued on the front end, so no visitor to the site meets it — and
	 * `readme.txt` discloses it, which is what wordpress.org asks of a plugin
	 * that talks to a third party.
	 *
	 * Nothing in this array reaches Crisp by being put here. It is queued into
	 * an array in the page, and the client that would send it is not fetched
	 * until a merchant presses a support button — see shim/crisp.js, which
	 * holds it back for exactly that reason. So this is the list of what a
	 * merchant hands over *when they ask for help*, not by visiting a screen.
	 * Keep it as short as it is, and keep `readme.txt` saying the same.
	 *
	 * A site can switch it off without editing the plugin: define
	 * `CLARA_AUDIT_DISABLE_SUPPORT_CHAT` in wp-config.php, or filter
	 * `clara_audit_support_chat`. The admin app then falls back to opening a
	 * pre-filled email, so every "Contact us" link keeps working — see
	 * admin-app/src/shim/crisp.js.
	 *
	 * @return array
	 */
	private static function support_data() {
		$enabled = ! ( defined( 'CLARA_AUDIT_DISABLE_SUPPORT_CHAT' ) && CLARA_AUDIT_DISABLE_SUPPORT_CHAT );

		/**
		 * Whether to load the support chat in the Clara admin screen.
		 *
		 * @param bool $enabled Currently enabled.
		 */
		$enabled = (bool) apply_filters( 'clara_audit_support_chat', $enabled );

		if ( ! $enabled ) {
			return array( 'chatEnabled' => false );
		}

		$plan = Clara_Audit_Plan::summary();

		return array(
			'chatEnabled'     => true,

			/*
			 * Crisp's *public* website id, not a credential: it ships in the
			 * HTML of every page that loads Crisp anywhere, and it identifies
			 * an inbox rather than authorising anything. Filterable so a
			 * reseller can point the chat at their own.
			 */
			'crispWebsiteId'  => (string) apply_filters( 'clara_audit_crisp_website_id', '8305e843-f408-4c73-8b4d-c65666845987' ),

			/*
			 * The mark beside the conversation. Its own artwork rather than
			 * the banner's logo: this one carries the wordmark, which suits a
			 * chat header and would be a smear at avatar size.
			 */
			'avatar'          => CLARA_AUDIT_PLUGIN_URL . 'assets/images/crisp-avatar.png',

			/*
			 * Who the agent is talking to. The site's own details — nothing is
			 * collected from the person reading the screen, and no WordPress
			 * user account is sent.
			 *
			 * The address is the site's admin email, which is where WordPress
			 * already writes about this install, rather than the signed-in
			 * user's: a conversation about a licence belongs to the site.
			 */
			'siteName'        => Clara_Audit_Identity::site_name(),
			'siteDomain'      => Clara_Audit_Identity::domain(),
			'siteEmail'       => (string) get_option( 'admin_email', '' ),
			'plan'            => isset( $plan['plan_name'] ) ? $plan['plan_name'] : '',
		);
	}

	/**
	 * Tell the developer the bundle has not been built.
	 *
	 * Only reachable from a source checkout — the released zip ships
	 * assets/build — so it says what to run rather than offering support.
	 *
	 * @return void
	 */
	public static function missing_build_notice() {
		printf(
			'<div class="notice notice-error clara-audit-keep"><p>%s</p><p><code>%s</code></p></div>',
			esc_html__( 'The Clara Accessibility Audit & AI Alt Text admin interface has not been built yet.', 'clara-accessibility-audit-ai-alt-text' ),
			esc_html( 'cd admin-app && npm install && npm run build' )
		);
	}
}
