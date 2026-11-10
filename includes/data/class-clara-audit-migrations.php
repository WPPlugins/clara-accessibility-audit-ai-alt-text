<?php
/**
 * The migration ladder.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Data migrations, run once each, in order, and recorded.
 *
 * ---------------------------------------------------------------------------
 * Why this exists alongside dbDelta
 * ---------------------------------------------------------------------------
 *
 * `Clara_Audit_Schema::install()` is the plugin's structural migration: dbDelta
 * diffs the CREATE TABLE statements against what is there and issues the
 * ALTERs. It is idempotent, it needs no version tracking, and for adding a
 * column it is the whole answer.
 *
 * What it cannot express is a change to *data* — renaming a settings field and
 * carrying its value across, backfilling a column that used to be computed,
 * rewriting an option so it is autoloaded, scheduling a cron event that did not
 * exist in the version a site is upgrading from. dbDelta compares schemas; none
 * of those is a schema difference. Before this class the plugin's entire answer
 * to "we changed the shape of the data" was to hope nobody ever did.
 *
 * The Shopify app has `php artisan migrate` and a `migrations` table with one
 * row per file, recorded only after that file's `up()` returns. This is the
 * same idea with the two differences WordPress forces:
 *
 *   - There is no deployer at a terminal. A WordPress plugin upgrades when
 *     somebody clicks "Update" or drops files over FTP, and the next page load
 *     has to notice. So the ladder runs from `plugins_loaded`, under a lock,
 *     and a failure has to be survivable rather than fatal.
 *   - Steps are keyed by an id, not a filename, and the applied ids live in one
 *     option. A step that throws is simply not recorded, so the next request
 *     retries it — which is why every step must be safe to run twice.
 *
 * ---------------------------------------------------------------------------
 * Adding a step
 * ---------------------------------------------------------------------------
 *
 * Add an entry to `steps()` keyed `<version>-<what-it-does>`, write the method,
 * and bump CLARA_AUDIT_DB_VERSION in the main plugin file. The id is permanent:
 * changing it re-runs the step on every site that already applied it.
 *
 * A step must be idempotent, must not assume the previous step succeeded, and
 * must not assume anything about how old the install is — a site can upgrade
 * from 1.0.0 straight to the current version, skipping every release in
 * between, and will then run every step in one request.
 */
class Clara_Audit_Migrations {

	/**
	 * Option holding the ids of steps already applied.
	 */
	const OPTION_APPLIED = 'clara_audit_migrations_applied';

	/**
	 * Transient held while the ladder runs.
	 */
	const LOCK = 'clara_audit_migrating';

	/**
	 * How long the lock survives if the request holding it dies.
	 *
	 * Long enough that a slow dbDelta on a busy host is not interrupted by a
	 * second request deciding the lock is stale; short enough that a fatal
	 * error does not block upgrades until somebody notices.
	 */
	const LOCK_TIMEOUT = 5 * MINUTE_IN_SECONDS;

	/**
	 * The ladder, oldest first.
	 *
	 * @return array<string,string> Step id => method name on this class.
	 */
	public static function steps() {
		/*
		 * Empty on purpose: this plugin's first release has no older data to
		 * repair. The first step a future version needs goes here.
		 */
		return array();
	}

	/**
	 * Bring this site up to date.
	 *
	 * Structural first, then data. dbDelta is safe to re-run, so it goes ahead
	 * of the ladder unconditionally rather than being a step: a step that has
	 * already been recorded would not re-run it, and a column added in the same
	 * release as a step that reads it has to exist first.
	 *
	 * @return array{
	 *     ran:array<int,string>,
	 *     failed:array<string,string>,
	 *     missing_tables:array<int,string>,
	 *     locked:bool
	 * }
	 */
	public static function run() {
		$result = array(
			'ran'            => array(),
			'failed'         => array(),
			'missing_tables' => array(),
			'locked'         => false,
		);

		if ( ! self::claim_lock() ) {
			// Another request is already doing this. Saying so is more useful
			// than blocking: the caller records nothing and tries again later.
			$result['locked'] = true;

			return $result;
		}

		try {
			$result['missing_tables'] = Clara_Audit_Schema::install();

			$applied = self::applied();

			foreach ( self::steps() as $id => $method ) {
				if ( in_array( $id, $applied, true ) ) {
					continue;
				}

				if ( ! method_exists( __CLASS__, $method ) ) {
					// A typo in steps() must not stall every later step.
					$result['failed'][ $id ] = 'no such method: ' . $method;

					continue;
				}

				try {
					call_user_func( array( __CLASS__, $method ) );
				} catch ( Exception $e ) {
					/*
					 * Not recorded, so the next request retries it. Later steps
					 * still run: they are independent by construction, and one
					 * failing step blocking the rest of the ladder for ever is
					 * the worse failure.
					 */
					$result['failed'][ $id ] = $e->getMessage();

					continue;
				}

				$applied[] = $id;
				$result['ran'][] = $id;

				// Recorded one at a time. A fatal error partway through the
				// ladder then loses at most the step that was running.
				update_option( self::OPTION_APPLIED, $applied, false );
			}
		} finally {
			self::release_lock();
		}

		return $result;
	}

	/**
	 * Step ids already applied to this site.
	 *
	 * @return string[]
	 */
	public static function applied() {
		$stored = get_option( self::OPTION_APPLIED );

		return is_array( $stored ) ? array_values( array_filter( $stored, 'is_string' ) ) : array();
	}

	/**
	 * Record every step as applied without running any of them.
	 *
	 * For a fresh install: the activator creates the tables and writes the
	 * defaults from scratch, so there is nothing for a migration to fix, and
	 * running steps written to repair older data against data that never
	 * existed is at best wasted work and at worst wrong.
	 *
	 * @return void
	 */
	public static function mark_all_applied() {
		update_option( self::OPTION_APPLIED, array_keys( self::steps() ), false );
	}

	/**
	 * Take the lock, if it is free.
	 *
	 * `add_option` with autoload off is the closest thing WordPress gives to an
	 * atomic test-and-set without a persistent object cache: it is an INSERT
	 * against a unique key, so exactly one of two concurrent requests wins.
	 * (`set_transient` is a read-then-write and both would think they won.)
	 *
	 * @return bool
	 */
	private static function claim_lock() {
		$now = time();

		if ( add_option( self::LOCK, $now, '', false ) ) {
			return true;
		}

		$held = (int) get_option( self::LOCK );

		// A request that died mid-ladder leaves the lock behind. Time it out
		// rather than requiring someone to find it in the options table.
		if ( $held && ( $now - $held ) > self::LOCK_TIMEOUT ) {
			update_option( self::LOCK, $now, false );

			return true;
		}

		return false;
	}

	/**
	 * Release the lock.
	 *
	 * @return void
	 */
	private static function release_lock() {
		delete_option( self::LOCK );
	}
}
