<?php
/**
 * Plan and quota accounting.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * What this install is allowed to do.
 *
 * The front door for entitlement questions. Everything underneath —
 * Clara_Audit_License_Service for which plan, Clara_Audit_Capabilities for what a
 * plan unlocks, Clara_Audit_Credits for what is left to spend — is reachable
 * directly, but callers should ask here so the policy lives in one place.
 */
class Clara_Audit_Plan {

	/**
	 * Whether this install has an active paid licence.
	 *
	 * @return bool
	 */
	public static function is_pro() {
		/**
		 * Filter the Pro entitlement.
		 *
		 * @param bool $is_pro Whether a paid plan is active.
		 */
		return (bool) apply_filters( 'clara_audit_is_pro', Clara_Audit_Plans::is_paid( Clara_Audit_License_Service::plan_id() ) );
	}

	/**
	 * The active plan.
	 *
	 * @return array
	 */
	public static function current() {
		return Clara_Audit_Plans::get( Clara_Audit_License_Service::plan_id() );
	}

	/**
	 * Whether a named capability is available on the current plan.
	 *
	 * Note that alt text and audits are *not* gated here — they are gated by
	 * the credit ledger, on every platform. See Clara_Audit_Capabilities.
	 *
	 * @param string $capability Capability slug, e.g. 'audits'.
	 * @return bool
	 */
	public static function can( $capability ) {
		$allowed = Clara_Audit_Capabilities::can( Clara_Audit_License_Service::plan_id(), $capability );

		/**
		 * Filter whether a plan capability is available.
		 *
		 * @param bool   $allowed    Whether the capability is available.
		 * @param string $capability The capability being checked.
		 */
		return (bool) apply_filters( 'clara_audit_plan_can', $allowed, $capability );
	}

	/**
	 * Plan, credits and capabilities, for the admin screens.
	 *
	 * @return array
	 */
	public static function summary() {
		$plan_id = Clara_Audit_License_Service::plan_id();
		$plan    = Clara_Audit_Plans::get( $plan_id );
		$credits = Clara_Audit_Credits::state();

		return array(
			'plan_id'            => $plan_id,
			'plan_name'          => $plan['name'],
			'interval'           => $plan['interval'],
			'tier'               => Clara_Audit_Capabilities::tier_of( $plan_id ),
			'is_paid'            => Clara_Audit_Plans::is_paid( $plan_id ),
			'credits_remaining'  => $credits['remaining'],
			'credits_allowance'  => $credits['allowance'],

			/*
			 * Whether a balance is worth showing at all. While the app is given
			 * away nothing is charged, so "300,000 of 300,000 left" is a number
			 * that will never move and reads as a limit rather than its absence.
			 */
			'credits_unmetered'  => Clara_Audit_Credits::unmetered(),

			'audit_cost'         => Clara_Audit_Plans::AUDIT_CREDIT_COST,
			'alt_text_cost'      => Clara_Audit_Plans::ALT_TEXT_CREDIT_COST,
		);
	}
}
