<?php
/**
 * Plan catalogue.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * The plans this product sells, mirrored from the other two platforms.
 *
 * A faithful copy of the Wix app's `plans.ts`, which is itself a copy of the
 * Shopify app's `PlanSeeder.php`. The same product costs the same everywhere,
 * and the three lists can be diffed field for field when pricing changes.
 *
 * Two conventions are inherited and matter:
 *
 *   1. `daily_quota` is 0 on every plan. Shopify has no daily cap, only a
 *      monthly one; the field is kept so the API response shape stays the same
 *      across platforms.
 *   2. On annual plans `total_credits` is the *yearly* headline figure. What
 *      is granted each month is one twelfth — see monthly_allowance(). Never
 *      read it directly when you mean "what does this site get this month".
 */
class Clara_Audit_Plans {

	/**
	 * Free credits granted each month.
	 *
	 * Ten rather than Shopify's zero, following Wix: enough for ten images or
	 * roughly three audits, so a site owner can see what they would be buying
	 * before they buy it. Shopify's free install can never try either feature,
	 * which is a worse first run and a worse conversion.
	 */
	const FREE_MONTHLY_CREDITS = 10;

	/**
	 * Credits one audit costs.
	 */
	const AUDIT_CREDIT_COST = 3;

	/**
	 * Credits one generated alt text costs.
	 */
	const ALT_TEXT_CREDIT_COST = 1;

	/**
	 * The catalogue.
	 *
	 * @return array<string,array>
	 */
	public static function all() {
		$plans = array(
			'free'               => array(
				'id'              => 'free',
				'name'            => 'Free',
				'type'            => 'FREE',
				'price'           => 0.0,
				'interval'        => 'MONTHLY',
				'daily_quota'     => 0,
				'monthly_quota'   => self::FREE_MONTHLY_CREDITS,
				'total_credits'   => self::FREE_MONTHLY_CREDITS,
			),

			/* Monthly. */
			'standard_monthly'   => array(
				'id'              => 'standard_monthly',
				'name'            => 'Standard',
				'type'            => 'RECURRING',
				'price'           => 8.00,
				'interval'        => 'MONTHLY',
				'daily_quota'     => 0,
				'monthly_quota'   => 1000,
				'total_credits'   => 1000,
			),
			'advanced_monthly'   => array(
				'id'              => 'advanced_monthly',
				'name'            => 'Advanced',
				'type'            => 'RECURRING',
				'price'           => 13.00,
				'interval'        => 'MONTHLY',
				'daily_quota'     => 0,
				'monthly_quota'   => 2000,
				'total_credits'   => 2000,
			),
			'enterprise_monthly' => array(
				'id'              => 'enterprise_monthly',
				'name'            => 'Enterprise',
				'type'            => 'RECURRING',
				'price'           => 18.00,
				'interval'        => 'MONTHLY',
				'daily_quota'     => 0,
				'monthly_quota'   => 3000,
				'total_credits'   => 3000,
			),
			'unlimited_monthly'  => array(
				'id'              => 'unlimited_monthly',
				'name'            => 'Unlimited',
				'type'            => 'RECURRING',
				'price'           => 99.99,
				'interval'        => 'MONTHLY',
				'daily_quota'     => 0,
				'monthly_quota'   => 300000,
				'total_credits'   => 300000,
			),

			/* Annual. Figures are yearly; see monthly_allowance(). */
			'standard_annual'    => array(
				'id'              => 'standard_annual',
				'name'            => 'Standard',
				'type'            => 'RECURRING',
				'price'           => 86.40,
				'interval'        => 'ANNUAL',
				'daily_quota'     => 0,
				'monthly_quota'   => 12000,
				'total_credits'   => 12000,
			),
			'advanced_annual'    => array(
				'id'              => 'advanced_annual',
				'name'            => 'Advanced',
				'type'            => 'RECURRING',
				'price'           => 140.40,
				'interval'        => 'ANNUAL',
				'daily_quota'     => 0,
				'monthly_quota'   => 24000,
				'total_credits'   => 24000,
			),
			'enterprise_annual'  => array(
				'id'              => 'enterprise_annual',
				'name'            => 'Enterprise',
				'type'            => 'RECURRING',
				'price'           => 194.40,
				'interval'        => 'ANNUAL',
				'daily_quota'     => 0,
				'monthly_quota'   => 36000,
				'total_credits'   => 36000,
			),
			'unlimited_annual'   => array(
				'id'              => 'unlimited_annual',
				'name'            => 'Unlimited',
				'type'            => 'RECURRING',
				'price'           => 1079.89,
				'interval'        => 'ANNUAL',
				'daily_quota'     => 0,
				'monthly_quota'   => 3600000,
				'total_credits'   => 3600000,
			),
		);

		/**
		 * Filter the plan catalogue.
		 *
		 * @param array<string,array> $plans The catalogue.
		 */
		return apply_filters( 'clara_audit_plans', $plans );
	}

	/**
	 * One plan, falling back to free for an unknown id.
	 *
	 * @param string|null $plan_id Plan identifier.
	 * @return array
	 */
	public static function get( $plan_id ) {
		$plans = self::all();
		$id     = is_string( $plan_id ) ? $plan_id : '';

		return isset( $plans[ $id ] ) ? $plans[ $id ] : $plans['free'];
	}

	/**
	 * What a plan grants for the current month.
	 *
	 * Annual plans carry yearly headline figures; a twelfth of that is what a
	 * site actually gets each month.
	 *
	 * @param string|null $plan_id Plan identifier.
	 * @return array{credits:int}
	 */
	public static function monthly_allowance( $plan_id ) {
		$plan    = self::get( $plan_id );
		$divisor = 'ANNUAL' === $plan['interval'] ? 12 : 1;

		return array(
			'credits' => (int) round( $plan['total_credits'] / $divisor ),
		);
	}

	/**
	 * Whether a plan id names a real paid plan.
	 *
	 * @param string|null $plan_id Plan identifier.
	 * @return bool
	 */
	public static function is_paid( $plan_id ) {
		$plan = self::get( $plan_id );

		return 'FREE' !== $plan['type'];
	}

	/* ------------------------------------------------------------------ *
	 * Complimentary access
	 * ------------------------------------------------------------------ */

	/**
	 * The plan currently being given away, if any.
	 *
	 * Reads the constant through a filter so tests — and a site that wants the
	 * real ladder back without editing wp-config.php — can switch it off.
	 *
	 * An override naming a plan that does not exist is ignored rather than
	 * resolved to free: a typo would otherwise silently downgrade every
	 * install rather than doing nothing.
	 *
	 * @return string Plan id, or '' when the app is being sold normally.
	 */
	public static function complimentary_plan_id() {
		$plan_id = defined( 'CLARA_AUDIT_COMPLIMENTARY_PLAN' ) ? (string) CLARA_AUDIT_COMPLIMENTARY_PLAN : '';

		/**
		 * Filter the complimentary plan.
		 *
		 * Return '' to serve the real plan ladder.
		 *
		 * @param string $plan_id Plan given to every install, or ''.
		 */
		$plan_id = (string) apply_filters( 'clara_audit_complimentary_plan', $plan_id );

		return isset( self::all()[ $plan_id ] ) ? $plan_id : '';
	}

	/**
	 * Whether every install is currently being served a plan it did not buy.
	 *
	 * Distinct from is_unlimited(), which asks about one install and is also
	 * true for a site that genuinely bought Unlimited. This asks whether the
	 * app is being given away at all, and is answerable without reading
	 * anything — which is what lets the credit path skip its writes entirely
	 * rather than reading a ledger to discover they do not matter.
	 *
	 * @return bool
	 */
	public static function complimentary_access_active() {
		return '' !== self::complimentary_plan_id();
	}

	/**
	 * The plan an install is actually served, which is not always the one stored.
	 *
	 * Every plan lookup in the plugin goes through here, by way of
	 * Clara_Audit_License_Service::plan_id(), so this is the single point where
	 * "what does this site hold" becomes "what does it get".
	 *
	 * @param string|null $stored_plan_id What the licence record says.
	 * @return string
	 */
	public static function effective_plan_id( $stored_plan_id ) {
		$complimentary = self::complimentary_plan_id();

		if ( '' !== $complimentary ) {
			return $complimentary;
		}

		$stored = is_string( $stored_plan_id ) ? $stored_plan_id : '';

		return '' !== $stored ? $stored : 'free';
	}

	/**
	 * Whether this plan should meet no quota guard at all.
	 *
	 * True both while the app is given away and for a site that has genuinely
	 * bought Unlimited — deliberately the same answer, because the two should
	 * behave identically. Callers use it to skip a check rather than to compare
	 * against a very large number, so a spend is never refused and a counter
	 * can never creep up on a ceiling.
	 *
	 * @param string|null $plan_id Plan identifier, already effective.
	 * @return bool
	 */
	public static function is_unlimited( $plan_id ) {
		return 0 === strpos( (string) $plan_id, 'unlimited' );
	}

	/**
	 * Whether the Pricing screen is offered at all.
	 *
	 * Derived, never set by hand. A visible pricing page while every install is
	 * being handed Unlimited would advertise a purchase that changes nothing.
	 *
	 * @return bool
	 */
	public static function pricing_visible() {
		return ! self::complimentary_access_active();
	}
}
