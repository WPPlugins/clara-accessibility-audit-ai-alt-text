<?php
/**
 * Plugin Name:       Clara Accessibility Audit & AI Alt Text
 * Description:       Audit your pages for accessibility problems and write AI alt text for the images in your Media Library.
 * Version:           1.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Accessify
 * Author URI:        https://accessify.app
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       clara-accessibility-audit-ai-alt-text
 * Domain Path:       /languages
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/*
 * ---------------------------------------------------------------------------
 * Constants
 * ---------------------------------------------------------------------------
 */

/*
 * Two kinds of constant live here, and the difference is deliberate.
 *
 * Facts about this copy of the code — the version, the schema version, where
 * the files are — are defined outright. Overriding them from wp-config.php
 * would let a site lie to the updater or to the migration ladder about what it
 * is running, and nothing good comes of that.
 *
 * Addresses of services this plugin talks to are defined only if they are not
 * already, so a staging site can point at a staging API by putting the define
 * in wp-config.php before WordPress loads plugins. That is the only way to do
 * it: a filter runs too late for a constant, and editing the plugin means the
 * change is lost at the next update.
 */

/** Plugin version. Also used as the admin-asset cache buster. */
define( 'CLARA_AUDIT_VERSION', '1.0.0' );

/**
 * Schema version.
 *
 * Bump whenever Clara_Audit_Schema changes, or whenever a migration step is added
 * to Clara_Audit_Migrations. Both run from the same comparison — see
 * Clara_Audit_Plugin::maybe_upgrade().
 */
define( 'CLARA_AUDIT_DB_VERSION', '1.0.0' );

define( 'CLARA_AUDIT_PLUGIN_FILE', __FILE__ );
define( 'CLARA_AUDIT_PLUGIN_DIR', plugin_dir_path( __FILE__ ) );
define( 'CLARA_AUDIT_PLUGIN_URL', plugin_dir_url( __FILE__ ) );
define( 'CLARA_AUDIT_PLUGIN_BASENAME', plugin_basename( __FILE__ ) );

/** REST namespace for the admin screens' routes. Nothing public is registered. */
define( 'CLARA_AUDIT_REST_NAMESPACE', 'clara-audit/v1' );

/** Cloud services: AI alt text and licensing, and audits. */
defined( 'CLARA_AUDIT_CLOUD_API' ) || define( 'CLARA_AUDIT_CLOUD_API', 'https://api.accessify.app' );
defined( 'CLARA_AUDIT_AUDIT_API' ) || define( 'CLARA_AUDIT_AUDIT_API', 'https://audit.accessify.app' );

/*
 * The Origin the audit service is told this request comes from.
 *
 * audit.accessify.app gates /api/getFullWaveReport on an Origin allow-list
 * (MainController::isAllowedOrigin) and refuses an absent one outright —
 * `if (empty($origin)) return false`. This plugin sent no Origin at all, so
 * every audit came back 403 "Unauthorized origin" before it reached validation.
 *
 * It is not a browser CORS check: these are server-to-server calls from PHP,
 * where nothing sets Origin on its own. The service is using the header to name
 * which Accessify client is calling — Shopify names its own backend, Wix names
 * its Wix host — and this names the product's own origin, which is already on
 * the list.
 *
 * The right long-term answer is an entry of its own for WordPress installs, and
 * an allow-list keyed on the licence rather than a header. Until then this is
 * a constant so a staging site can be pointed elsewhere from wp-config.php
 * without touching plugin code.
 */
defined( 'CLARA_AUDIT_AUDIT_ORIGIN' ) || define( 'CLARA_AUDIT_AUDIT_ORIGIN', 'https://accessify.app' );

/*
 * Where a merchant buys a plan.
 *
 * WordPress has no in-admin billing the way Shopify does, and a plugin may not
 * take payment inside wp-admin. So the Plans screen links out: the merchant
 * buys on accessify.app, receives a licence key, and pastes it back in.
 *
 * The plan id and this site's URL travel as query parameters so the checkout
 * can preselect the plan and bind the licence — a link the merchant clicks,
 * never a request this plugin makes on its own.
 */
defined( 'CLARA_AUDIT_PRICING_URL' ) || define( 'CLARA_AUDIT_PRICING_URL', 'https://accessify.app/wordpress/pricing' );

/** Where the merchant finds a key they have already bought. */
defined( 'CLARA_AUDIT_ACCOUNT_URL' ) || define( 'CLARA_AUDIT_ACCOUNT_URL', 'https://accessify.app/account/licenses' );

/**
 * Complimentary access: the plan every install is served, free.
 *
 * ---------------------------------------------------------------------------
 * The one switch
 * ---------------------------------------------------------------------------
 *
 * While this names a plan, that plan outranks whatever an install has stored —
 * including the empty id a fresh install carries. Set it to '' and the plan
 * ladder comes back exactly as it was, with no second place to remember.
 *
 * Ported from the Wix app's COMPLIMENTARY_PLAN_ID, and deliberately the same
 * shape, for the same three reasons:
 *
 *   - **Storage stays truthful.** The licence record keeps meaning what the
 *     site actually holds. Stamping `unlimited_monthly` into every install
 *     would be irreversible in the only way that matters: on the day this is
 *     switched off, every one of those sites would still hold a free Unlimited
 *     plan and nothing would remember they had never paid for it.
 *   - **It is a read-time decision, applied in one place.** Every plan lookup
 *     already funnels through Clara_Audit_License_Service::plan_id(), so
 *     overriding there covers quotas, credits, capabilities and every
 *     admin screen at once.
 *   - **Licensing is untouched.** A key activated while this is set is still
 *     validated and still recorded — simply outranked until the override is
 *     lifted.
 *
 * Whether the Pricing screen is offered is derived from this, never set by
 * hand: see Clara_Audit_Plans::pricing_visible(). A pricing page shown while
 * every install is being given Unlimited would advertise a purchase that
 * changes nothing.
 */
defined( 'CLARA_AUDIT_COMPLIMENTARY_PLAN' ) || define( 'CLARA_AUDIT_COMPLIMENTARY_PLAN', 'unlimited_monthly' );

/*
 * CLARA_AUDIT_LICENSE_KEY is deliberately NOT defined here.
 *
 * A site that deploys from source — where wp-content is rebuilt on every
 * release and the database is not — has nowhere to type a licence key that
 * survives. Defining it in wp-config.php is the answer, and
 * Clara_Audit_License_Service reads it when it is set, treating it as the key and
 * refusing to let the Plans screen overwrite it. Defining a default here would
 * mean the constant is always set and that check could never tell the two
 * apart.
 */

/*
 * ---------------------------------------------------------------------------
 * Autoloader
 * ---------------------------------------------------------------------------
 */

require_once CLARA_AUDIT_PLUGIN_DIR . 'includes/class-clara-audit-autoloader.php';
Clara_Audit_Autoloader::register();

/*
 * ---------------------------------------------------------------------------
 * Lifecycle hooks
 * ---------------------------------------------------------------------------
 *
 * Registered against the file rather than inside a class method so WordPress
 * can resolve them before the plugin has finished booting.
 */

register_activation_hook( __FILE__, array( 'Clara_Audit_Activator', 'activate' ) );
register_deactivation_hook( __FILE__, array( 'Clara_Audit_Deactivator', 'deactivate' ) );

/*
 * ---------------------------------------------------------------------------
 * Boot
 * ---------------------------------------------------------------------------
 */

/**
 * Main plugin instance.
 *
 * @return Clara_Audit_Plugin
 */
function clara_audit() {
	return Clara_Audit_Plugin::instance();
}

clara_audit()->init();
