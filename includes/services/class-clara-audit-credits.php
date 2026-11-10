<?php
/**
 * The credit ledger.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * What this site may still spend on AI features this month.
 *
 * Credits — not plan tiers — are what actually gates alt-text generation and
 * audits, on all three platforms. See Clara_Audit_Capabilities for why.
 *
 * The balance resets on the first request of a new calendar month rather than
 * on a schedule, so a site with no cron and no traffic is not left holding last
 * month's balance forever.
 *
 * **This is a read-modify-write on an option, not an atomic counter.** Two
 * requests that spend at the same instant can both read the same balance, so a
 * busy moment can overshoot by a credit or two. That is tolerable here, and the
 * places where it would not be are handled where they arise: the admin path
 * spends once per click, the queue claims each row in SQL before working on it
 * (`Clara_Audit_Alt_Text_Repository::claim()`). A future feature that can spend
 * in parallel at volume belongs in a table with a conditional UPDATE.
 */
class Clara_Audit_Credits {

	/**
	 * Option holding the ledger.
	 */
	const OPTION = 'clara_audit_credits';

	/**
	 * The ledger, with any pending monthly reset already applied.
	 *
	 * @return array{remaining:int,allowance:int,period:string,spent:int}
	 */
	public static function state() {
		$stored = get_option( self::OPTION );
		$stored = is_array( $stored ) ? $stored : array();

		$period    = self::current_period();
		$allowance = self::allowance();

		/*
		 * While nothing is being charged, the stored ledger is left exactly as
		 * it is — not reset, not topped up, not reconciled against the new
		 * allowance.
		 *
		 * The reconciliation below exists for a real mid-month upgrade, and it
		 * would fire here too: an install sitting on 5 of 10 credits would have
		 * 299,990 added to it the moment the giveaway began, and subtracted
		 * again the moment it ended. Both writes are correct arithmetic and
		 * both are wrong in principle — the day the giveaway is switched off,
		 * what a site holds should be what it held before, not the result of
		 * two large sums cancelling out.
		 *
		 * A full balance is reported rather than the stale stored one, so any
		 * surface that ignores the unlimited flag still shows something true.
		 */
		if ( self::unmetered() ) {
			return array(
				'period'    => isset( $stored['period'] ) ? (string) $stored['period'] : $period,
				'remaining' => $allowance,
				'allowance' => $allowance,
				'spent'     => 0,
			);
		}

		if ( ! isset( $stored['period'] ) || $stored['period'] !== $period ) {
			$stored = array(
				'period'    => $period,
				'remaining' => $allowance,
				'allowance' => $allowance,
				'spent'     => 0,
			);

			update_option( self::OPTION, $stored, false );

			return $stored;
		}

		/*
		 * An upgrade mid-month raises the allowance. The difference is added to
		 * the balance rather than replacing it, so a site that already spent
		 * some of the old allowance is not credited twice or reset to zero.
		 */
		if ( (int) $stored['allowance'] !== $allowance ) {
			$difference             = $allowance - (int) $stored['allowance'];
			$stored['remaining']    = max( 0, (int) $stored['remaining'] + $difference );
			$stored['allowance']    = $allowance;

			update_option( self::OPTION, $stored, false );
		}

		return array(
			'period'    => $stored['period'],
			'remaining' => (int) $stored['remaining'],
			'allowance' => (int) $stored['allowance'],
			'spent'     => (int) ( isset( $stored['spent'] ) ? $stored['spent'] : 0 ),
		);
	}

	/**
	 * Credits left this month.
	 *
	 * @return int
	 */
	public static function remaining() {
		$state = self::state();

		return $state['remaining'];
	}

	/**
	 * Whether this site can afford something.
	 *
	 * @param int $cost Credits required.
	 * @return bool
	 */
	public static function can_afford( $cost ) {
		if ( self::unmetered() ) {
			return true;
		}

		return self::remaining() >= max( 1, (int) $cost );
	}

	/**
	 * Whether this install is charged for AI features at all.
	 *
	 * True while the app is given away, and for a site that genuinely bought
	 * Unlimited — deliberately the same answer, because the two should behave
	 * identically.
	 *
	 * @return bool
	 */
	public static function unmetered() {
		return Clara_Audit_Plans::is_unlimited( Clara_Audit_License_Service::plan_id() );
	}

	/**
	 * Spend credits.
	 *
	 * Refuses rather than going negative: the caller must check the result
	 * before doing the work it was paying for.
	 *
	 * @param int $cost Credits to spend.
	 * @return bool Whether the credits were deducted.
	 */
	public static function spend( $cost ) {
		$cost = max( 1, (int) $cost );

		/*
		 * An unmetered install is not charged at all.
		 *
		 * Not "charged against a very large ceiling" — nothing is written, so
		 * the balance never moves and no sequence of audits or alt-text runs
		 * can walk it down to a refusal. That matters most while the app is
		 * given away, when a site meeting a credit wall would be meeting a
		 * limit nobody sold them.
		 */
		if ( self::unmetered() ) {
			return true;
		}

		$state = self::state();

		if ( $state['remaining'] < $cost ) {
			return false;
		}

		$state['remaining'] -= $cost;
		$state['spent']     += $cost;

		update_option( self::OPTION, $state, false );

		/**
		 * Fires after credits are spent.
		 *
		 * @param int   $cost  Credits deducted.
		 * @param array $state The ledger after the deduction.
		 */
		do_action( 'clara_audit_credits_spent', $cost, $state );

		return true;
	}

	/**
	 * Spend for as many items as the balance allows, in one write.
	 *
	 * `spend()` in a loop is a read-modify-write of an option per item, so
	 * queueing two hundred images was two hundred reads and two hundred writes
	 * of the same row inside one request — and two hundred chances for a
	 * concurrent caller to interleave and overshoot the allowance.
	 *
	 * This asks the balance once, decides how many of the batch it covers, and
	 * writes once. A caller that cannot afford the whole batch gets a count
	 * back and does that much: half a batch charged for and queued is honest,
	 * where half a batch charged for and not queued is not.
	 *
	 * @param int $items Items to pay for.
	 * @param int $cost  Credits per item.
	 * @return int How many items were paid for.
	 */
	public static function spend_for( $items, $cost ) {
		$items = max( 0, (int) $items );
		$cost  = max( 1, (int) $cost );

		if ( 0 === $items ) {
			return 0;
		}

		// Unmetered: every item is affordable and nothing is written. See spend().
		if ( self::unmetered() ) {
			return $items;
		}

		$state     = self::state();
		$affordable = min( $items, intdiv( (int) $state['remaining'], $cost ) );

		if ( $affordable < 1 ) {
			return 0;
		}

		$total = $affordable * $cost;

		$state['remaining'] -= $total;
		$state['spent']     += $total;

		update_option( self::OPTION, $state, false );

		/** This mirrors spend(); see its documentation. */
		do_action( 'clara_audit_credits_spent', $total, $state );

		return $affordable;
	}

	/**
	 * Give credits back.
	 *
	 * Called when work was paid for and then failed — a site should not lose
	 * credits to an upstream error it had no part in.
	 *
	 * @param int $cost Credits to return.
	 * @return void
	 */
	public static function refund( $cost ) {
		// Nothing was taken, so there is nothing to give back — and handing one
		// out would let a failing job mint credits the ledger never spent.
		if ( self::unmetered() ) {
			return;
		}

		$cost  = max( 1, (int) $cost );
		$state = self::state();

		$state['remaining'] = min( $state['allowance'], $state['remaining'] + $cost );
		$state['spent']     = max( 0, $state['spent'] - $cost );

		update_option( self::OPTION, $state, false );
	}

	/**
	 * This month's allowance, from the active plan.
	 *
	 * @return int
	 */
	private static function allowance() {
		$allowance = Clara_Audit_Plans::monthly_allowance( Clara_Audit_License_Service::plan_id() );

		return (int) $allowance['credits'];
	}

	/**
	 * The current billing period, in the site's timezone.
	 *
	 * @return string
	 */
	private static function current_period() {
		return current_time( 'Y-m' );
	}
}
