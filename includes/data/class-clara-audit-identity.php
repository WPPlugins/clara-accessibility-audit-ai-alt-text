<?php
/**
 * Site identity — the WordPress counterpart of the Shopify `settings` row.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Who this install is, as far as the Accessify cloud is concerned.
 *
 * On Shopify a shop is a row in `settings` carrying `generated_id` (the site
 * ID) plus the store's domain and contact details. A WordPress install is a
 * single site, so the same facts live in options and in WordPress's own
 * knowledge of itself.
 */
class Clara_Audit_Identity {

	/**
	 * Option holding the site ID.
	 */
	const OPTION_SITE_ID = 'clara_audit_site_id';

	/**
	 * The site ID, creating it if this site does not have one yet.
	 *
	 * Sent with every request to the Accessify cloud, so it must survive deactivation, plugin updates and settings resets. It is only
	 * ever written when absent.
	 *
	 * @return string
	 */
	public static function site_id() {
		$id = get_option( self::OPTION_SITE_ID );

		if ( is_string( $id ) && '' !== $id ) {
			return $id;
		}

		return self::ensure_site_id();
	}

	/**
	 * Mint the site ID if it is missing, and return it.
	 *
	 * add_option() rather than update_option(): it is a no-op when the row
	 * already exists, so two concurrent requests cannot overwrite each other's
	 * freshly generated ID.
	 *
	 * @return string
	 */
	public static function ensure_site_id() {
		$existing = get_option( self::OPTION_SITE_ID );

		if ( is_string( $existing ) && '' !== $existing ) {
			return $existing;
		}

		$id = wp_generate_uuid4();

		add_option( self::OPTION_SITE_ID, $id, '', true );

		// Re-read: if another request won the race, its value is the real one.
		$stored = get_option( self::OPTION_SITE_ID );

		return is_string( $stored ) && '' !== $stored ? $stored : $id;
	}

	/**
	 * The site's host, without a leading `www.`.
	 *
	 * Without `www.`, so example.com and www.example.com are one site.
	 *
	 * @return string
	 */
	public static function domain() {
		$host = wp_parse_url( home_url(), PHP_URL_HOST );

		if ( ! is_string( $host ) || '' === $host ) {
			return '';
		}

		return preg_replace( '/^www\./i', '', strtolower( $host ) );
	}

	/**
	 * Site title, used where the Shopify payload sends the shop name.
	 *
	 * @return string
	 */
	public static function site_name() {
		return (string) get_bloginfo( 'name' );
	}

	/**
	 * The site's public address, with no trailing slash.
	 *
	 * home_url() rather than site_url(): audits fetch the public-facing
	 * pages, which is what home_url() describes when WordPress is installed in a
	 * subdirectory.
	 *
	 * @return string
	 */
	public static function backend_url() {
		return untrailingslashit( home_url() );
	}
}
