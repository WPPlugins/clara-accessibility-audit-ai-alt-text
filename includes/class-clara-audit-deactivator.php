<?php
/**
 * Deactivation routine.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Cleans up transient state only.
 *
 * Deactivation must never touch settings or reports — site owners deactivate
 * to troubleshoot a theme conflict and expect everything back when they switch it
 * on again. Data removal belongs in uninstall.php, behind an explicit opt-in.
 */
class Clara_Audit_Deactivator {

	/**
	 * Run on plugin deactivation.
	 *
	 * @return void
	 */
	public static function deactivate( $network_wide = false ) {
		if ( is_multisite() && $network_wide ) {
			/*
			 * Cron events and transients are per site, so a network
			 * deactivation has to visit each one. Capped for the same reason
			 * activation is — except there is no lazy path here, so whatever is
			 * left beyond the cap is a scheduled event with no listener, which
			 * WordPress drops on its own once the hook stops existing.
			 */
			foreach ( get_sites( array( 'fields' => 'ids', 'number' => Clara_Audit_Activator::NETWORK_ACTIVATION_LIMIT ) ) as $site_id ) {
				switch_to_blog( $site_id );
				self::clean_site();
				restore_current_blog();
			}

			/**
			 * Fires after deactivation cleanup.
			 */
			do_action( 'clara_audit_deactivated' );

			return;
		}

		self::clean_site();

		/**
		 * Fires after deactivation cleanup.
		 */
		do_action( 'clara_audit_deactivated' );
	}

	/**
	 * Clear this site's transient state.
	 *
	 * @return void
	 */
	private static function clean_site() {
		/*
		 * Unschedule the alt-text drain.
		 *
		 * A single event left in the cron array outlives the plugin that
		 * created it: WordPress keeps firing a hook nothing listens to, and on
		 * reactivation the queue would start draining before the merchant had
		 * asked for anything. WordPress.org checks for this.
		 */
		wp_clear_scheduled_hook( Clara_Audit_Alt_Text_Service::CRON_HOOK );

		// The daily maintenance event, for the same reason — and this one is
		// recurring, so a stale entry would fire every day for ever.
		Clara_Audit_Retention::unschedule();

		/*
		 * The migration lock, in case a request died holding it. It times out
		 * on its own, but a merchant who deactivates and reactivates to fix a
		 * stuck upgrade should not then have to wait out the timeout.
		 */
		delete_option( Clara_Audit_Migrations::LOCK );
	}
}
