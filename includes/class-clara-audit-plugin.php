<?php
/**
 * Plugin bootstrap and hook wiring.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Singleton that owns the plugin's lifecycle.
 *
 * Mirrors the role of Laravel's service providers in the Shopify app: nothing
 * here does work of its own, it only decides what gets wired and when.
 */
class Clara_Audit_Plugin {

	/**
	 * Option holding the installed schema version.
	 */
	const OPTION_DB_VERSION = 'clara_audit_db_version';

	/**
	 * Option recording that the last schema install left tables missing.
	 */
	const OPTION_SCHEMA_ERROR = 'clara_audit_schema_error';

	/**
	 * Sole instance.
	 *
	 * @var Clara_Audit_Plugin|null
	 */
	private static $instance = null;

	/**
	 * Guards against a double init() if the bootstrap file is included twice.
	 *
	 * @var bool
	 */
	private $booted = false;

	/**
	 * Get the singleton.
	 *
	 * @return Clara_Audit_Plugin
	 */
	public static function instance() {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}

		return self::$instance;
	}

	/**
	 * Private constructor — use instance().
	 */
	private function __construct() {}

	/**
	 * Wire the plugin into WordPress.
	 *
	 * @return void
	 */
	public function init() {
		if ( $this->booted ) {
			return;
		}

		$this->booted = true;

		/*
		 * No load_plugin_textdomain() call.
		 *
		 * WordPress has loaded translations for a wordpress.org-hosted plugin
		 * by itself since 4.6, and calling it anyway is what the plugin review
		 * flags: it is redundant, and getting the timing wrong loads
		 * translations too early. The `languages/` directory and the .pot file
		 * stay — they are what the translation site reads.
		 */
		add_action( 'plugins_loaded', array( $this, 'maybe_upgrade' ) );

		// A site created while the plugin is network-active never fires the
		// activation hook, so it would otherwise have no tables and no site ID.
		add_action( 'wp_initialize_site', array( 'Clara_Audit_Activator', 'on_new_site' ), 20 );

		// And a site that is deleted has to take its tables with it.
		add_filter( 'wpmu_drop_tables', array( 'Clara_Audit_Schema', 'drop_tables_with_site' ), 10, 2 );

		// Admin routes only. Nothing in this plugin is reachable by a visitor.
		add_action( 'rest_api_init', array( 'Clara_Audit_Rest_Admin', 'register_routes' ) );

		// The backstop that drains the alt-text queue when the site owner is not
		// sitting on the screen polling it.
		Clara_Audit_Alt_Text_Service::register();

		/*
		 * The daily maintenance event.
		 *
		 * One event, three subscribers, each registering its own listener — the
		 * plugin does not own a "run everything" method, because a failure in
		 * one of these must not stop the others and a reader should be able to
		 * find what runs nightly by grepping for the hook.
		 *
		 *   Retention        — trim old audit reports.
		 *   Licence          — re-check the key, so a revoked licence is
		 *                      noticed on a site nobody opens the Plans screen
		 *                      on. Without this the grace period never expires
		 *                      because the code that expires it is never
		 *                      reached.
		 *   Alt-text sweep   — refund credits for jobs that died mid-flight.
		 *                      This already runs from the screen's poll; on the
		 *                      cron it also runs for a site whose merchant
		 *                      queued a batch and closed the tab.
		 */
		Clara_Audit_Retention::register();
		Clara_Audit_License_Service::register();

		add_action( Clara_Audit_Retention::CRON_HOOK, array( 'Clara_Audit_Alt_Text_Service', 'sweep' ) );

		/*
		 * An alt-text job row outlives its image otherwise — and a queued row
		 * for an attachment that no longer exists takes a slot in every drain
		 * only to fail. Deleting an image mid-batch should cost nothing and
		 * leave nothing.
		 */
		add_action( 'delete_attachment', array( 'Clara_Audit_Alt_Text_Repository', 'forget' ) );

		if ( is_admin() ) {
			Clara_Audit_Admin_Menu::register();
			Clara_Audit_Admin_Assets::register();
			Clara_Audit_Admin_Notices::register();
		}
	}

	/**
	 * Run schema upgrades when the shipped version is newer than the installed one.
	 *
	 * Activation already does this, but a plugin updated in place (via the
	 * updater or by overwriting files over FTP) never fires the activation hook,
	 * so the check has to run on every load. It is a single option read in the
	 * common case, and since 1.2.0 that option is autoloaded, so on the common
	 * path it is not even a query.
	 *
	 * The version is stamped whether or not the tables were created. That looks
	 * wrong and is deliberate: this runs on `plugins_loaded`, so leaving the
	 * version alone to "retry next time" means every front-end page load on a
	 * site that genuinely cannot CREATE pays for wp-admin/includes/upgrade.php
	 * plus four dbDelta passes, for ever. The failure is recorded instead, and
	 * Clara_Audit_Admin_Notices offers the merchant a retry — which is a person
	 * deciding to try again, rather than a loop hoping the host changed its
	 * mind.
	 *
	 * @return void
	 */
	public function maybe_upgrade() {
		$installed = get_option( self::OPTION_DB_VERSION );

		if ( CLARA_AUDIT_DB_VERSION === $installed ) {
			return;
		}

		$result = Clara_Audit_Migrations::run();

		if ( $result['locked'] ) {
			// Another request is mid-ladder. Stamp nothing; whichever request
			// holds the lock finishes the job.
			return;
		}

		Clara_Audit_Identity::ensure_site_id();

		self::record_schema_result( $result );

		update_option( self::OPTION_DB_VERSION, CLARA_AUDIT_DB_VERSION, true );
	}

	/**
	 * Record — or clear — the outcome of a schema install.
	 *
	 * @param array $result Return value of Clara_Audit_Migrations::run().
	 * @return void
	 */
	public static function record_schema_result( array $result ) {
		$missing = isset( $result['missing_tables'] ) ? (array) $result['missing_tables'] : array();
		$failed  = isset( $result['failed'] ) ? (array) $result['failed'] : array();

		if ( ! $missing && ! $failed ) {
			delete_option( self::OPTION_SCHEMA_ERROR );

			return;
		}

		update_option(
			self::OPTION_SCHEMA_ERROR,
			array(
				'tables' => array_values( $missing ),
				'steps'  => $failed,
				'at'     => time(),
			),
			false
		);
	}
}
