<?php
/**
 * Activation routine.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Creates tables and mints the site ID.
 *
 * Port of the Shopify app's AppInstallListener — same defaults, same "create
 * once, never clobber" semantics (Laravel's updateOrCreate).
 */
class Clara_Audit_Activator {

	/**
	 * Sites a single network activation will set up before handing the rest to
	 * the lazy path. See network_sites().
	 */
	const NETWORK_ACTIVATION_LIMIT = 200;

	/**
	 * Run on plugin activation.
	 *
	 * @param bool $network_wide True when network-activated on multisite.
	 * @return void
	 */
	public static function activate( $network_wide = false ) {
		if ( is_multisite() && $network_wide ) {
			foreach ( self::network_sites() as $site_id ) {
				switch_to_blog( $site_id );
				self::install_site();
				restore_current_blog();
			}

			return;
		}

		self::install_site();
	}

	/**
	 * Sites to install onto during a network activation.
	 *
	 * Capped, because this runs inside the request that clicked "Network
	 * Activate": a network with thousands of sites would spend a minute
	 * creating four tables apiece and hit max_execution_time somewhere in the
	 * middle, leaving activation in an unknown state.
	 *
	 * Capping is safe because this loop is an optimisation, not the mechanism.
	 * `Clara_Audit_Plugin::maybe_upgrade()` runs on `plugins_loaded` and does
	 * exactly what `install_site()` does whenever the stored schema version is
	 * not the shipped one — so a site this loop never reaches sets itself up on
	 * its first page load, and a site created later is caught by
	 * `wp_initialize_site`.
	 *
	 * @return int[]
	 */
	private static function network_sites() {
		/**
		 * Filter how many sites a network activation installs onto eagerly.
		 *
		 * @param int $limit Maximum sites.
		 */
		$limit = (int) apply_filters( 'clara_audit_network_activation_limit', self::NETWORK_ACTIVATION_LIMIT );

		return get_sites(
			array(
				'fields' => 'ids',
				'number' => max( 1, $limit ),
			)
		);
	}

	/**
	 * Install onto the current site.
	 *
	 * Every step is idempotent: re-activating a configured site must never
	 * reset a site owner's settings or re-issue their site ID.
	 *
	 * @return void
	 */
	public static function install_site() {
		$fresh = ! get_option( Clara_Audit_Plugin::OPTION_DB_VERSION );

		$missing = Clara_Audit_Schema::install();

		if ( $fresh ) {
			/*
			 * A fresh install has no old data, so there is nothing for a
			 * migration to repair — every step is recorded as done without
			 * being run. Steps are written to fix data written by an older
			 * version; running them against data that never existed is at best
			 * wasted work and at worst wrong.
			 */
			Clara_Audit_Migrations::mark_all_applied();
		} else {
			// Re-activating an existing install: bring it up the ladder.
			$result  = Clara_Audit_Migrations::run();
			$missing = $result['locked'] ? $missing : $result['missing_tables'];
		}

		Clara_Audit_Identity::ensure_site_id();

		// Nightly retention, licence re-check and stuck-job sweep.
		Clara_Audit_Retention::schedule();

		if ( ! get_option( 'clara_audit_installed_at' ) ) {
			add_option( 'clara_audit_installed_at', gmdate( 'Y-m-d H:i:s' ), '', false );
		}

		Clara_Audit_Plugin::record_schema_result( array( 'missing_tables' => $missing ) );

		// Autoloaded: maybe_upgrade() reads it on plugins_loaded, i.e. on every
		// request including every front-end one.
		if ( false === get_option( Clara_Audit_Plugin::OPTION_DB_VERSION ) ) {
			add_option( Clara_Audit_Plugin::OPTION_DB_VERSION, CLARA_AUDIT_DB_VERSION, '', true );
		} else {
			update_option( Clara_Audit_Plugin::OPTION_DB_VERSION, CLARA_AUDIT_DB_VERSION, true );
		}

		/**
		 * Fires once the plugin's tables and defaults are in place.
		 *
		 * @param string $widget_id The site's widget identifier.
		 */
		do_action( 'clara_audit_activated', Clara_Audit_Identity::site_id() );
	}

	/**
	 * Install onto a site created while the plugin is network-active.
	 *
	 * @param int|WP_Site $site Site ID or object.
	 * @return void
	 */
	public static function on_new_site( $site ) {
		if ( ! function_exists( 'is_plugin_active_for_network' ) ) {
			require_once ABSPATH . 'wp-admin/includes/plugin.php';
		}

		if ( ! is_plugin_active_for_network( CLARA_AUDIT_PLUGIN_BASENAME ) ) {
			return;
		}

		$site_id = $site instanceof WP_Site ? (int) $site->blog_id : (int) $site;

		switch_to_blog( $site_id );
		self::install_site();
		restore_current_blog();
	}
}
