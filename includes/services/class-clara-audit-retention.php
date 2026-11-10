<?php
/**
 * Data retention.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Keeps the audit-report table from growing without bound.
 *
 * Each report carries a whole audit payload in a longtext, so a few hundred of
 * them is megabytes on the site owner's host — in the backup they take nightly,
 * the export they download and the migration they pay for. Nobody involved has
 * a reason to know the table exists, so the plugin keeps it trimmed itself.
 *
 * ---------------------------------------------------------------------------
 * Shape
 * ---------------------------------------------------------------------------
 *
 * One daily cron event, `clara_audit_daily_maintenance`, which this class and two
 * others subscribe to — see Clara_Audit_Plugin::init(). One event rather than
 * three keeps the cron array small and means a site has exactly one thing to
 * look at when scheduled work stops.
 *
 * Every delete is bounded: BATCH rows per statement, MAX_BATCHES statements per
 * tick. A tick therefore always ends, on any size of table, without holding a
 * lock long enough to matter. There is deliberately no sleep() anywhere: a
 * WP-Cron tick runs inside a real HTTP request, and sleeping in one only holds
 * a PHP worker open.
 */
class Clara_Audit_Retention {

	/**
	 * The daily maintenance event.
	 */
	const CRON_HOOK = 'clara_audit_daily_maintenance';

	/**
	 * Rows per DELETE.
	 */
	const BATCH = 500;

	/**
	 * DELETEs per tick. 500 x 20 = 10,000 rows a night.
	 */
	const MAX_BATCHES = 20;

	/**
	 * Audit reports kept, newest first.
	 *
	 * Bounded by count rather than by age: a site that audits twice a year would
	 * lose every report it has to a date cutoff, while a site that audits daily
	 * would keep hundreds.
	 */
	const AUDIT_KEEP = 200;

	/**
	 * Subscribe to the maintenance event.
	 *
	 * @return void
	 */
	public static function register() {
		add_action( self::CRON_HOOK, array( __CLASS__, 'sweep' ) );
	}

	/**
	 * Schedule the daily event if it is not already scheduled.
	 *
	 * Offset by an hour so it does not fire inside the activation request
	 * itself on a site where WP-Cron runs on the next page load.
	 *
	 * @return void
	 */
	public static function schedule() {
		if ( ! wp_next_scheduled( self::CRON_HOOK ) ) {
			wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', self::CRON_HOOK );
		}
	}

	/**
	 * Remove the daily event.
	 *
	 * @return void
	 */
	public static function unschedule() {
		wp_clear_scheduled_hook( self::CRON_HOOK );
	}

	/**
	 * Trim what is past keeping.
	 *
	 * @return array{audit_reports:int} Rows deleted.
	 */
	public static function sweep() {
		$deleted = array(
			'audit_reports' => self::prune_audit_reports(),
		);

		/**
		 * Fires after a retention sweep.
		 *
		 * @param array $deleted Rows removed, per table.
		 */
		do_action( 'clara_audit_retention_swept', $deleted );

		return $deleted;
	}

	/**
	 * Keep only the newest AUDIT_KEEP reports.
	 *
	 * @return int Rows deleted.
	 */
	private static function prune_audit_reports() {
		global $wpdb;

		$name = Clara_Audit_Schema::table( Clara_Audit_Schema::TABLE_AUDIT_REPORTS );

		/**
		 * Filter how many stored audit reports to keep.
		 *
		 * @param int $keep Reports kept, newest first. 0 keeps everything.
		 */
		$keep = max( 0, (int) apply_filters( 'clara_audit_reports_kept', self::AUDIT_KEEP ) );

		if ( 0 === $keep ) {
			return 0;
		}

		/*
		 * Find the id of the newest report to delete rather than using a
		 * subquery with LIMIT, which MySQL refuses inside a DELETE on the same
		 * table ("You can't specify target table for update in FROM clause").
		 */
		$boundary = $wpdb->get_var( // phpcs:ignore WordPress.DB.DirectDatabaseQuery, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
			$wpdb->prepare(
				"SELECT id FROM `{$name}` ORDER BY id DESC LIMIT 1 OFFSET %d", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				$keep
			)
		);

		if ( null === $boundary ) {
			return 0;
		}

		$deleted = 0;

		for ( $batch = 0; $batch < self::MAX_BATCHES; $batch++ ) {
			$removed = $wpdb->query( // phpcs:ignore WordPress.DB.DirectDatabaseQuery, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
				$wpdb->prepare(
					"DELETE FROM `{$name}` WHERE id <= %d LIMIT %d", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
					(int) $boundary,
					self::BATCH
				)
			);

			// false is an error, 0 is "nothing left to do" — both end the loop.
			if ( ! $removed ) {
				break;
			}

			$deleted += (int) $removed;

			if ( (int) $removed < self::BATCH ) {
				break;
			}
		}

		return $deleted;
	}
}
