<?php
/**
 * Admin notices.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * The one admin notice this plugin shows: its tables could not be created.
 *
 * Deliberately narrow: the notice appears on the plugin's own screen and on the
 * Plugins screen, which is where the problem gets fixed. A plugin that puts a
 * banner on every screen in wp-admin teaches people to dismiss its warnings
 * without reading them, and the one that matters gets dismissed too.
 */
class Clara_Audit_Admin_Notices {

	/**
	 * Hook the notice in.
	 *
	 * @return void
	 */
	public static function register() {
		add_action( 'admin_notices', array( __CLASS__, 'maybe_show_schema_notice' ) );
		add_action( 'admin_post_clara_audit_retry_schema', array( __CLASS__, 'handle_retry_schema' ) );
	}

	/**
	 * Say so when the plugin's tables were not created.
	 *
	 * dbDelta fails silently — on a host whose database user has no CREATE
	 * privilege, or where a security plugin blocks DDL, it returns an ordinary
	 * array and nothing anywhere is different. Every audit save then
	 * fails, every alt-text job fails, and the merchant sees empty screens.
	 *
	 * This is the one condition worth interrupting someone about that they can
	 * do nothing about themselves — so the notice names the tables, so they can
	 * hand it to their host, and offers a retry for the case where the block
	 * was temporary.
	 *
	 * @return void
	 */
	public static function maybe_show_schema_notice() {
		if ( ! current_user_can( Clara_Audit_Admin_Menu::CAPABILITY ) ) {
			return;
		}

		if ( ! self::on_a_relevant_screen() ) {
			return;
		}

		$error = get_option( Clara_Audit_Plugin::OPTION_SCHEMA_ERROR );

		if ( ! is_array( $error ) || empty( $error['tables'] ) ) {
			return;
		}

		global $wpdb;

		$names = array_map(
			static function ( $name ) use ( $wpdb ) {
				return $wpdb->prefix . $name;
			},
			(array) $error['tables']
		);

		printf(
			'<div class="notice notice-error clara-audit-keep"><p><strong>%s</strong></p><p>%s</p><p><code>%s</code></p><p>%s</p><p>%s</p></div>',
			esc_html__( 'Clara Accessibility Audit & AI Alt Text could not create its database tables', 'clara-accessibility-audit-ai-alt-text' ),
			esc_html__( 'Audit reports and AI alt text need these tables. Until they exist, those screens will stay empty and nothing will be recorded.', 'clara-accessibility-audit-ai-alt-text' ),
			esc_html( implode( ', ', $names ) ),
			esc_html__( 'This usually means the database user for this site cannot create tables, or a security plugin is blocking it. Your host can confirm which.', 'clara-accessibility-audit-ai-alt-text' ),
			wp_kses_post( self::retry_link() )
		);
	}

	/**
	 * The retry button for the schema notice.
	 *
	 * A person choosing to try again, rather than the plugin re-running dbDelta
	 * on every page load hoping the host changed its mind — see
	 * Clara_Audit_Plugin::maybe_upgrade() for why that matters.
	 *
	 * @return string
	 */
	private static function retry_link() {
		$url = wp_nonce_url(
			admin_url( 'admin-post.php?action=clara_audit_retry_schema' ),
			'clara_audit_retry_schema'
		);

		return sprintf(
			'<a class="button button-primary" href="%s">%s</a>',
			esc_url( $url ),
			esc_html__( 'Try again', 'clara-accessibility-audit-ai-alt-text' )
		);
	}

	/**
	 * Re-run the schema install on request.
	 *
	 * @return void
	 */
	public static function handle_retry_schema() {
		if ( ! current_user_can( Clara_Audit_Admin_Menu::CAPABILITY ) ) {
			wp_die( esc_html__( 'You do not have permission to do that.', 'clara-accessibility-audit-ai-alt-text' ) );
		}

		check_admin_referer( 'clara_audit_retry_schema' );

		Clara_Audit_Plugin::record_schema_result(
			array( 'missing_tables' => Clara_Audit_Schema::install() )
		);

		wp_safe_redirect( admin_url( 'admin.php?page=' . Clara_Audit_Admin_Menu::SLUG ) );
		exit;
	}

	/**
	 * Whether the current screen is one where this notice can be acted on.
	 *
	 * @return bool
	 */
	private static function on_a_relevant_screen() {
		if ( ! function_exists( 'get_current_screen' ) ) {
			return false;
		}

		$screen = get_current_screen();

		if ( ! $screen ) {
			return false;
		}

		if ( 'plugins' === $screen->base ) {
			return true;
		}

		return false !== strpos( (string) $screen->id, Clara_Audit_Admin_Menu::SLUG );
	}
}
