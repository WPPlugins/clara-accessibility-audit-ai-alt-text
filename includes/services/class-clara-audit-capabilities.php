<?php
/**
 * What each plan is allowed to do.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Capability gating, mirrored from the Wix app's `capabilities.ts`.
 *
 * The important thing this file records is that **the ladder is quota, not
 * capability**. The Shopify app sells five tiers and its marketing describes a
 * feature ladder, but its code enforces almost none of it: `PlanSeeder` gives
 * each plan nothing but a quota and a credit balance, and the only plan
 * middleware asks one question — has this merchant chosen a plan at all?
 * Audits and alt-text generation carry no tier check. What stops a site
 * running them is that it holds no credits.
 *
 * Gating a second time on tier would refuse a site twice for one limit. So
 * everything sits at `free` here.
 *
 * Do not add an entry above `free` for anything that runs on the site. A
 * wordpress.org plugin may not lock functionality it contains behind payment
 * (Guideline 5); what can be charged for is the service — AI alt text and
 * audits — and that is metered by the credit ledger, not by this table.
 *
 * Nothing in this plugin refuses anything on the strength of this table, and
 * that is not an oversight: every entry is `free`, so there is nothing to
 * refuse. See `Clara_Audit_Rest_Admin::plan_detail()`.
 *
 * It stays because it is the vocabulary the three platforms share, and because
 * the moment a capability does need gating, `Clara_Audit_Plan::can()` is where to
 * ask. Do not read this file as a description of what the plugin enforces —
 * what actually gates the paid features is the credit ledger.
 */
class Clara_Audit_Capabilities {

	/**
	 * Tiers, least to most capable. The index is the rank.
	 */
	const TIER_ORDER = array( 'free', 'standard', 'advanced', 'enterprise', 'unlimited' );

	/**
	 * Lowest tier that unlocks each capability.
	 *
	 * @return array<string,string>
	 */
	public static function minimum_tiers() {
		$tiers = array(
			// Metered by the credit ledger, not by tier.
			'alt_text'          => 'free',
			'audits'            => 'free',

			// Support-side only; never enforced in code.
			'dedicated_manager' => 'unlimited',
		);

		/**
		 * Filter the minimum tier for each capability.
		 *
		 * @param array<string,string> $tiers Capability => tier.
		 */
		return apply_filters( 'clara_audit_capability_tiers', $tiers );
	}

	/**
	 * The tier a plan id belongs to.
	 *
	 * Plan ids are `<tier>_<interval>`; monthly and annual of the same tier are
	 * deliberately identical in capability, because the annual price is a
	 * discount rather than a different product.
	 *
	 * @param string|null $plan_id Plan identifier.
	 * @return string
	 */
	public static function tier_of( $plan_id ) {
		$id = is_string( $plan_id ) ? $plan_id : 'free';

		if ( 'free' === $id || ! isset( Clara_Audit_Plans::all()[ $id ] ) ) {
			return 'free';
		}

		$prefix = explode( '_', $id )[0];

		return in_array( $prefix, self::TIER_ORDER, true ) ? $prefix : 'free';
	}

	/**
	 * A tier's rank.
	 *
	 * @param string $tier Tier name.
	 * @return int
	 */
	public static function rank( $tier ) {
		$index = array_search( $tier, self::TIER_ORDER, true );

		return false === $index ? 0 : (int) $index;
	}

	/**
	 * Whether a plan unlocks a capability.
	 *
	 * @param string|null $plan_id    Plan identifier.
	 * @param string      $capability Capability slug.
	 * @return bool
	 */
	public static function can( $plan_id, $capability ) {
		$tiers = self::minimum_tiers();

		if ( ! isset( $tiers[ $capability ] ) ) {
			// An unknown capability is not a licence to do anything.
			return false;
		}

		return self::rank( self::tier_of( $plan_id ) ) >= self::rank( $tiers[ $capability ] );
	}
}
