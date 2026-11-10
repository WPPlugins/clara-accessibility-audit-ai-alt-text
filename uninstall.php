<?php
/**
 * Uninstall routine.
 *
 * Runs when the plugin is deleted from the Plugins screen — not on
 * deactivation. Settings, audit reports and alt-text history are kept unless
 * the site owner explicitly opted in to removal, because deleting and reinstalling is a common way to
 * fix a broken update and must not cost them their configuration.
 *
 * @package ClaraAudit
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

/**
 * Remove every trace of the plugin from the current site.
 *
 * @return void
 */
function clara_audit_uninstall_site() {
	/*
	 * Scheduled events go whether or not the merchant opted in to data removal.
	 *
	 * They are not the merchant's data — they are this plugin's machinery, and
	 * a cron entry outlives the plugin that created it. WordPress goes on
	 * firing a hook nothing listens to on every site that ever had Accessify
	 * installed, for ever. The opt-in is about keeping settings and reports
	 * through a delete-and-reinstall; it was never about leaving litter in the
	 * cron array.
	 */
	wp_clear_scheduled_hook( 'clara_audit_process_alt_text' );
	wp_clear_scheduled_hook( 'clara_audit_daily_maintenance' );

	// Same reasoning: a lock left behind by a request that died is machinery.
	delete_option( 'clara_audit_migrating' );

	if ( ! get_option( 'clara_audit_remove_data_on_uninstall' ) ) {
		return;
	}

	global $wpdb;

	$tables = array(
		'clara_audit_reports',
		'clara_audit_image_alt',
	);

	foreach ( $tables as $name ) {
		$table = $wpdb->prefix . $name;

		// Table identifiers cannot be bound as prepared parameters; the name is
		// a literal from the list above plus $wpdb->prefix.
		$wpdb->query( "DROP TABLE IF EXISTS `{$table}`" ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared, WordPress.DB.DirectDatabaseQuery, WordPress.DB.DirectDatabaseQuery.SchemaChange
	}

	$options = array(
		'clara_audit_site_id',
		'clara_audit_license',
		'clara_audit_credits',
		'clara_audit_db_version',
		'clara_audit_installed_at',
		'clara_audit_remove_data_on_uninstall',
		'clara_audit_migrations_applied',
		'clara_audit_schema_error',
	);

	foreach ( $options as $option ) {
		delete_option( $option );
	}

	/*
	 * Rate-limit counters are not listed: they are transients with a two-minute
	 * life, so by the time anyone reads this they are already gone. Deleting
	 * them would mean a LIKE scan of the options table for no benefit.
	 */
}

if ( is_multisite() ) {
	foreach ( get_sites( array( 'fields' => 'ids', 'number' => 0 ) ) as $clara_audit_site_id ) {
		switch_to_blog( $clara_audit_site_id );
		clara_audit_uninstall_site();
		restore_current_blog();
	}
} else {
	clara_audit_uninstall_site();
}
