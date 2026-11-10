<?php
/**
 * Database schema.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Owns the plugin's two custom tables: audit reports and the alt-text history.
 *
 * Small settings live in wp_options. Only data that grows — one row per audit,
 * one row per image described — earns a table.
 */
class Clara_Audit_Schema {

	/**
	 * Unprefixed table names.
	 */
	const TABLE_AUDIT_REPORTS = 'clara_audit_reports';
	const TABLE_IMAGE_ALT     = 'clara_audit_image_alt';

	/**
	 * Fully qualified table name for the current site.
	 *
	 * @param string $name One of the TABLE_* constants.
	 * @return string
	 */
	public static function table( $name ) {
		global $wpdb;

		return $wpdb->prefix . $name;
	}

	/**
	 * All table names, for install and uninstall.
	 *
	 * @return string[]
	 */
	public static function tables() {
		return array(
			self::TABLE_AUDIT_REPORTS,
			self::TABLE_IMAGE_ALT,
		);
	}

	/**
	 * Create or upgrade every table.
	 *
	 * dbDelta is diff-based, so this is safe to run repeatedly and is how
	 * column additions ship in later versions.
	 *
	 * It is also completely silent when it fails. On a host whose database user
	 * has no CREATE privilege — or where a security plugin blocks DDL — dbDelta
	 * returns an ordinary array and the caller carries on believing the tables
	 * exist. Every audit save then fails, every alt-text job fails, and the
	 * merchant sees empty screens with nothing anywhere saying why. So this
	 * checks afterwards and says what is missing; the caller decides what to do
	 * about it.
	 *
	 * @return string[] Unprefixed names of tables that still do not exist.
	 */
	public static function install() {
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';

		global $wpdb;
		$charset_collate = $wpdb->get_charset_collate();

		foreach ( self::definitions( $charset_collate ) as $sql ) {
			dbDelta( $sql );
		}

		return self::missing_tables();
	}

	/**
	 * Which of this plugin's tables are not in the database.
	 *
	 * @return string[] Unprefixed names.
	 */
	public static function missing_tables() {
		global $wpdb;

		$missing = array();

		foreach ( self::tables() as $name ) {
			$table = self::table( $name );

			$found = $wpdb->get_var( // phpcs:ignore WordPress.DB.DirectDatabaseQuery
				$wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $table ) )
			);

			if ( $found !== $table ) {
				$missing[] = $name;
			}
		}

		return $missing;
	}

	/**
	 * Add this site's tables to the list core drops when a subsite is deleted.
	 *
	 * A multisite network is the one place the plugin's single-tenant reasoning
	 * does not hold: a network really does have tenants, and deleting one has
	 * to take its data with it, or the network accumulates four dead tables per
	 * deleted site for ever.
	 *
	 * Core runs this filter inside the switched-to blog, so self::table()
	 * prefixes for the site being deleted, and core issues the DROPs itself.
	 *
	 * Partial by nature, and worth knowing why: `wp_uninitialize_site()` runs in
	 * whichever request deleted the site — normally Network Admin › Sites —
	 * which loads network-active plugins plus the plugins active on the network's
	 * main site. It never loads the deleted subsite's own active_plugins. So
	 * this catches the network-activated case and the case where the main site
	 * also runs Accessify, and misses a subsite that activated the plugin on its
	 * own. There is no hook that would catch that one; core simply does not load
	 * the plugin that would register it.
	 *
	 * @param string[] $tables  Tables core will drop.
	 * @param int      $site_id Site being deleted.
	 * @return string[]
	 */
	public static function drop_tables_with_site( $tables, $site_id ) {
		unset( $site_id );

		$tables = is_array( $tables ) ? $tables : array();

		foreach ( self::tables() as $name ) {
			$tables[] = self::table( $name );
		}

		return $tables;
	}

	/**
	 * Drop every table. Only ever called from uninstall.php.
	 *
	 * @return void
	 */
	public static function drop_all() {
		global $wpdb;

		foreach ( self::tables() as $name ) {
			$table = $wpdb->prefix . $name;

			// Table identifiers cannot be bound as prepared parameters, and the
			// name is built from a class constant plus $wpdb->prefix — no input
			// from the request reaches it.
			$wpdb->query( "DROP TABLE IF EXISTS `{$table}`" ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared, WordPress.DB.DirectDatabaseQuery, WordPress.DB.DirectDatabaseQuery.SchemaChange, PluginCheck.Security.DirectDB.UnescapedDBParameter -- table names are $wpdb->prefix plus a class constant; values are bound through prepare().
		}
	}

	/**
	 * CREATE TABLE statements.
	 *
	 * dbDelta is fussy: lowercase types, `KEY` (never `INDEX`), one column per
	 * line, and exactly two spaces after `PRIMARY KEY`. Reformatting these will
	 * silently produce duplicate-column ALTERs on every load.
	 *
	 * @param string $charset_collate Result of $wpdb->get_charset_collate().
	 * @return string[]
	 */
	private static function definitions( $charset_collate ) {
		$audit_reports = self::table( self::TABLE_AUDIT_REPORTS );
		$image_alt     = self::table( self::TABLE_IMAGE_ALT );

		$sql = array();

		// Accessibility audit runs. `url` is text rather than varchar(2048)
		// so it stays clear of InnoDB's row-size limit under utf8mb4.
		$sql[] = "CREATE TABLE {$audit_reports} (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			url text NOT NULL,
			report longtext NOT NULL,
			score smallint(5) unsigned DEFAULT NULL,
			errors_count int(10) unsigned NOT NULL DEFAULT 0,
			warnings_count int(10) unsigned NOT NULL DEFAULT 0,
			features_count int(10) unsigned NOT NULL DEFAULT 0,
			created_at datetime DEFAULT NULL,
			updated_at datetime DEFAULT NULL,
			PRIMARY KEY  (id),
			KEY created_at (created_at)
		) {$charset_collate};";

		/*
		 * AI alt-text history.
		 *
		 * The generated value itself lives where WordPress expects it —
		 * the `_wp_attachment_image_alt` post meta — so alt text keeps working
		 * if the plugin is removed. This table records what was changed and
		 * from what, so a merchant can review or roll back, and it doubles as
		 * the job queue: `status` is queued / processing / processed / failed.
		 *
		 * `charged` exists so a stuck row is refunded exactly once. Re-queuing
		 * work already in flight is free, and a sweep that ran twice must not
		 * hand back two credits for one spend.
		 *
		 * `attempts` is what stops a transient failure from being permanent. A
		 * 429 or a five-second outage used to write the image off, refund it
		 * and leave the merchant to notice and press the button again; now the
		 * row goes back on the queue with the credit still committed to it, and
		 * only a row that has failed this many times in a row is given up on.
		 *
		 * `status_updated` exists because the stuck sweep asks for the oldest
		 * rows still in flight; without it that filesorts the whole table on
		 * every generate call.
		 *
		 * That note is here rather than beside the index, which is where it
		 * used to be. dbDelta reads a CREATE TABLE line by line and takes every
		 * line between the parentheses for a column or key definition — a
		 * comment inside the statement is parsed as four of them, and MySQL is
		 * sent `ALTER TABLE … ADD COLUMN /*`. It had been doing that on every
		 * upgrade since the table was added; nothing said so, because dbDelta
		 * reports nothing and the test harness stubs it out. A real install
		 * with WP_DEBUG on is what found it.
		 */
		$sql[] = "CREATE TABLE {$image_alt} (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			attachment_id bigint(20) unsigned NOT NULL,
			old_alt text DEFAULT NULL,
			new_alt text DEFAULT NULL,
			status varchar(20) NOT NULL DEFAULT 'queued',
			message text DEFAULT NULL,
			charged tinyint(1) NOT NULL DEFAULT 0,
			attempts tinyint(3) unsigned NOT NULL DEFAULT 0,
			generated_at datetime DEFAULT NULL,
			updated_at datetime DEFAULT NULL,
			PRIMARY KEY  (id),
			UNIQUE KEY attachment_id (attachment_id),
			KEY status (status),
			KEY status_updated (status, updated_at)
		) {$charset_collate};";

		return $sql;
	}
}
