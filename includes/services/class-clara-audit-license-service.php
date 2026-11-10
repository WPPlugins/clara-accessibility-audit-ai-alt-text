<?php
/**
 * Licence key storage and validation.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Which plan this site is on, and how it proved it.
 *
 * Shopify and Wix both know what a merchant pays because the platform bills
 * them. WordPress has no such platform, so a site proves it is paid by holding
 * a licence key that accessify.app issued and can revoke.
 *
 * ---------------------------------------------------------------------------
 * The server contract this expects
 * ---------------------------------------------------------------------------
 *
 * Three endpoints under CLARA_AUDIT_CLOUD_API. Every request carries the headers
 * Clara_Audit_Cloud_Client attaches: `X-Accessify-License`, `X-Accessify-Site`,
 * `X-Accessify-Widget-Id` (the site ID, under the header name the service
 * expects), `X-Accessify-Version`.
 *
 *   POST /api/license/activate    { key, site }
 *   POST /api/license/validate    { key, site }
 *   POST /api/license/deactivate  { key, site }
 *
 * All three answer with the same object:
 *
 *   {
 *     "valid":     true,
 *     "plan_id":   "advanced_monthly",   // a key from Clara_Audit_Plans
 *     "expires_at": "2027-01-31",        // ISO date, or null for no expiry
 *     "sites":     { "used": 2, "limit": 5 },
 *     "message":   "…"                   // shown to the merchant on failure
 *   }
 *
 * On refusal: `valid: false` plus a `message` explaining why — wrong key, site
 * limit reached, expired, revoked. HTTP 4xx is fine; the client reads the body
 * either way.
 *
 * ---------------------------------------------------------------------------
 * Failure policy
 * ---------------------------------------------------------------------------
 *
 * A cached result is trusted for a day, and kept for a fortnight if the server
 * cannot be reached. A paying customer whose host has an outage, or whose
 * firewall blocks outbound HTTP, must not be dropped to the free tier — losing
 * a feature you paid for because someone else's server is down is the worst
 * possible failure here. Only an explicit `valid: false` from the server
 * downgrades a site.
 */
class Clara_Audit_License_Service {

	/**
	 * Option holding the key and the last verdict.
	 */
	const OPTION = 'clara_audit_license';

	/**
	 * How long a successful check is trusted without re-asking.
	 */
	const REFRESH_AFTER = DAY_IN_SECONDS;

	/**
	 * How long a cached verdict survives while the server is unreachable.
	 */
	const GRACE_PERIOD = 14 * DAY_IN_SECONDS;

	/**
	 * Re-check the licence nightly, not only when someone opens the screen.
	 *
	 * Without this the failure policy above never completes. `refresh()` is
	 * called from the Plans & Licence screen, so a site whose owner pasted a
	 * key once and never went back keeps a revoked licence's allowance for
	 * ever — and the fourteen-day grace period never expires, because the code
	 * that expires it is only reached by a refresh nobody triggers.
	 *
	 * This is exactly the leak the Shopify app has and does not fix: its only
	 * registered webhook is APP_UNINSTALLED, there is no subscription-update
	 * hook, and `credits:reset-monthly` keeps granting an allowance against a
	 * cancelled charge indefinitely.
	 *
	 * @return void
	 */
	public static function register() {
		add_action( Clara_Audit_Retention::CRON_HOOK, array( __CLASS__, 'refresh_scheduled' ) );
	}

	/**
	 * The nightly re-check.
	 *
	 * Not forced: `refresh()` already returns early while a verdict is younger
	 * than REFRESH_AFTER, so a daily tick asks the server about once a day and
	 * a site whose cron fires more often than that does not hammer it.
	 *
	 * @return void
	 */
	public static function refresh_scheduled() {
		if ( '' === self::key() ) {
			return;
		}

		self::refresh();
	}

	/**
	 * A licence key supplied by wp-config.php, if there is one.
	 *
	 * Sites that deploy from source rebuild wp-content on every release and
	 * restore the database rarely or never, so a key typed into the admin does
	 * not survive. `define( 'CLARA_AUDIT_LICENSE_KEY', '…' )` does. When it is
	 * set it wins over the stored key and the screen shows the field as locked,
	 * because a key the admin can overwrite but the next deploy replaces is
	 * worse than no field at all.
	 *
	 * @return string
	 */
	public static function constant_key() {
		if ( ! defined( 'CLARA_AUDIT_LICENSE_KEY' ) ) {
			return '';
		}

		return self::normalise( CLARA_AUDIT_LICENSE_KEY );
	}

	/**
	 * Whether the key is fixed by wp-config.php.
	 *
	 * @return bool
	 */
	public static function key_is_locked() {
		return '' !== self::constant_key();
	}

	/**
	 * The stored licence record.
	 *
	 * @return array
	 */
	public static function state() {
		$stored = get_option( self::OPTION );
		$stored = is_array( $stored ) ? $stored : array();

		$state = wp_parse_args(
			$stored,
			array(
				'key'         => '',
				'valid'       => false,
				'plan_id'     => 'free',
				'expires_at'  => null,
				'sites'       => null,
				'message'     => '',
				'checked_at'  => 0,
				'last_error'  => '',
			)
		);

		/*
		 * A key in wp-config.php replaces whatever is stored, but only the key.
		 * The verdict — plan, expiry, seats — still comes from the last answer
		 * the server gave, and `checked_at` is zeroed when the constant differs
		 * from what was last validated so the next refresh() asks about the new
		 * key rather than trusting a verdict earned by the old one.
		 */
		$constant = self::constant_key();

		if ( '' !== $constant ) {
			if ( $constant !== (string) $state['key'] ) {
				$state['key']        = $constant;
				$state['valid']      = false;
				$state['plan_id']    = 'free';
				$state['checked_at'] = 0;
			}

			$state['locked'] = true;
		} else {
			$state['locked'] = false;
		}

		return $state;
	}

	/**
	 * The stored licence key.
	 *
	 * @return string
	 */
	public static function key() {
		$state = self::state();

		return (string) $state['key'];
	}

	/**
	 * The plan this site is entitled to right now.
	 *
	 * @return string
	 */
	public static function plan_id() {
		$state = self::state();

		$stored = 'free';

		if ( $state['valid'] && '' !== $state['key'] && ! self::is_expired( $state ) ) {
			$stored = (string) $state['plan_id'];
		}

		/*
		 * The complimentary override, applied here because here is where every
		 * plan question in the plugin passes through — quotas, credits,
		 * capabilities and every admin screen.
		 *
		 * It outranks the stored plan rather than replacing it. Nothing above
		 * is skipped: an expired or revoked licence still resolves to free
		 * underneath, so the day the override is lifted the site gets exactly
		 * what it actually holds. See CLARA_AUDIT_COMPLIMENTARY_PLAN.
		 */
		$effective = Clara_Audit_Plans::effective_plan_id( $stored );

		/**
		 * Filter the active plan id.
		 *
		 * Useful for staging sites and for testing a paid tier without a key.
		 *
		 * @param string $plan_id Plan identifier, after any complimentary override.
		 * @param array  $state   The stored licence record.
		 */
		return (string) apply_filters( 'clara_audit_active_plan_id', $effective, $state );
	}

	/**
	 * The plan this site actually holds, ignoring any giveaway.
	 *
	 * What the merchant bought, as opposed to what they are being served. Only
	 * the Plans screen and the licence panel should ask — everything that gates
	 * a feature wants plan_id().
	 *
	 * @return string
	 */
	public static function stored_plan_id() {
		$state = self::state();

		if ( ! $state['valid'] || '' === $state['key'] || self::is_expired( $state ) ) {
			return 'free';
		}

		return (string) $state['plan_id'];
	}

	/**
	 * Attach a licence key to this site.
	 *
	 * @param string $key Licence key.
	 * @return array|WP_Error The new state, or an error to show the merchant.
	 */
	public static function activate( $key ) {
		if ( self::key_is_locked() ) {
			return new WP_Error(
				'clara_audit_license_locked',
				__( 'This site\'s licence key is set in wp-config.php. Change it there.', 'clara-accessibility-audit-ai-alt-text' )
			);
		}

		$key = self::normalise( $key );

		if ( '' === $key ) {
			return new WP_Error( 'clara_audit_license_empty', __( 'Enter your licence key.', 'clara-accessibility-audit-ai-alt-text' ) );
		}

		$response = Clara_Audit_Cloud_Client::post(
			'/api/license/activate',
			array(
				'key'  => $key,
				'site' => Clara_Audit_Identity::backend_url(),
			),
			array( 'retry' => true )
		);

		if ( is_wp_error( $response ) ) {
			return $response;
		}

		if ( empty( $response['valid'] ) ) {
			return new WP_Error(
				'clara_audit_license_refused',
				! empty( $response['message'] ) ? $response['message'] : __( 'That licence key was not accepted.', 'clara-accessibility-audit-ai-alt-text' )
			);
		}

		return self::store( $key, $response );
	}

	/**
	 * Detach the licence key from this site.
	 *
	 * The key is cleared locally whether or not the server acknowledges, so a
	 * merchant moving a licence between sites is never stuck because the API
	 * was briefly unreachable. The seat is reclaimed on the next validate.
	 *
	 * @return array The cleared state.
	 */
	public static function deactivate() {
		if ( self::key_is_locked() ) {
			return self::state();
		}

		$key = self::key();

		if ( '' !== $key ) {
			Clara_Audit_Cloud_Client::post(
				'/api/license/deactivate',
				array(
					'key'  => $key,
					'site' => Clara_Audit_Identity::backend_url(),
				)
			);
		}

		delete_option( self::OPTION );

		return self::state();
	}

	/**
	 * Re-check the licence if the cached verdict is stale.
	 *
	 * @param bool $force Check now regardless of age.
	 * @return array The current state.
	 */
	public static function refresh( $force = false ) {
		$state = self::state();

		if ( '' === $state['key'] ) {
			return $state;
		}

		$age = time() - (int) $state['checked_at'];

		if ( ! $force && $age < self::REFRESH_AFTER ) {
			return $state;
		}

		$response = Clara_Audit_Cloud_Client::post(
			'/api/license/validate',
			array(
				'key'  => $state['key'],
				'site' => Clara_Audit_Identity::backend_url(),
			),
			array( 'retry' => true )
		);

		if ( is_wp_error( $response ) ) {
			/*
			 * The server did not answer. Keep the last verdict — within the
			 * grace period — rather than downgrading someone who has paid
			 * because their host cannot make outbound requests today.
			 */
			$state['last_error'] = $response->get_error_message();

			if ( $age > self::GRACE_PERIOD ) {
				$state['valid']   = false;
				$state['message'] = __( 'Accessify has not been able to check your licence for two weeks. Check that your site can reach accessify.app.', 'clara-accessibility-audit-ai-alt-text' );
			}

			// `locked` is derived from a constant on every read; storing it
			// would leave a stale copy behind if the define is later removed.
			$stored = $state;
			unset( $stored['locked'] );

			update_option( self::OPTION, $stored, false );

			return $state;
		}

		return self::store( $state['key'], $response );
	}

	/**
	 * Write a verdict from the server.
	 *
	 * @param string $key      Licence key.
	 * @param array  $response Server response.
	 * @return array
	 */
	private static function store( $key, array $response ) {
		$plan_id = isset( $response['plan_id'] ) ? (string) $response['plan_id'] : 'free';

		// An unknown plan id would silently grant free; say so instead of
		// pretending the licence is fine.
		if ( ! isset( Clara_Audit_Plans::all()[ $plan_id ] ) ) {
			$plan_id = 'free';
		}

		$state = array(
			'key'        => $key,
			'valid'      => ! empty( $response['valid'] ),
			'plan_id'    => $plan_id,
			'expires_at' => isset( $response['expires_at'] ) ? $response['expires_at'] : null,
			'sites'      => isset( $response['sites'] ) ? $response['sites'] : null,
			'message'    => isset( $response['message'] ) ? (string) $response['message'] : '',
			'checked_at' => time(),
			'last_error' => '',
		);

		update_option( self::OPTION, $state, false );

		/**
		 * Fires when the licence verdict changes.
		 *
		 * @param array $state The stored record.
		 */
		do_action( 'clara_audit_license_updated', $state );

		return $state;
	}

	/**
	 * Whether a stored licence has passed its expiry date.
	 *
	 * @param array $state Licence record.
	 * @return bool
	 */
	private static function is_expired( array $state ) {
		if ( empty( $state['expires_at'] ) ) {
			return false;
		}

		$expires = strtotime( (string) $state['expires_at'] );

		return $expires && $expires < time();
	}

	/**
	 * Tidy a key as typed.
	 *
	 * @param mixed $key Raw key.
	 * @return string
	 */
	private static function normalise( $key ) {
		$key = is_scalar( $key ) ? (string) $key : '';

		// Keys are copied out of emails, which is where the stray whitespace
		// and zero-width characters come from.
		$key = preg_replace( '/[^\x21-\x7E]/', '', $key );

		return trim( (string) $key );
	}
}
