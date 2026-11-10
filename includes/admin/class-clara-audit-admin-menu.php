<?php
/**
 * Admin menu and screen container.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Registers the Clara screen in wp-admin.
 *
 * One real WordPress page hosts the whole app; the submenu entries are deep
 * links into its fragment router. That keeps navigation instant — Polaris is a
 * large bundle, and reloading it per screen would make the app feel slower than
 * the Shopify original it is replacing — while still giving merchants the
 * sidebar entries they expect to find.
 */
class Clara_Audit_Admin_Menu {

	/**
	 * Page slug of the container screen.
	 */
	const SLUG = 'clara-audit';

	/**
	 * Capability required to see and use the screen.
	 */
	const CAPABILITY = 'manage_options';

	/**
	 * Hook the menu into wp-admin.
	 *
	 * @return void
	 */
	public static function register() {
		add_action( 'admin_menu', array( __CLASS__, 'add_menu' ) );
	}

	/**
	 * Add the top-level menu and its deep links.
	 *
	 * @return void
	 */
	public static function add_menu() {
		/*
		 * Labelled with the plugin's own name. Accessify is the author, and the
		 * name wordpress.org asked the plugin to stop using; the menu is where a
		 * site owner meets it every day, so it says Clara.
		 *
		 * The slug stays `clara-audit`. Every hook suffix, deep link and stored
		 * screen reference is built from the slug, never from this label, so
		 * the label can change without moving anything.
		 */
		$hook = add_menu_page(
			__( 'Clara Accessibility Audit & AI Alt Text', 'clara-accessibility-audit-ai-alt-text' ),
			__( 'Clara Accessibility', 'clara-accessibility-audit-ai-alt-text' ),
			self::CAPABILITY,
			self::SLUG,
			array( __CLASS__, 'render' ),
			'dashicons-universal-access-alt',
			58
		);

		// The first submenu entry would otherwise repeat the menu title.
		add_submenu_page(
			self::SLUG,
			__( 'Dashboard', 'clara-accessibility-audit-ai-alt-text' ),
			__( 'Dashboard', 'clara-accessibility-audit-ai-alt-text' ),
			self::CAPABILITY,
			self::SLUG,
			array( __CLASS__, 'render' )
		);

		/*
		 * The rest of the screens.
		 *
		 * WordPress accepts a URL where a submenu slug is expected and renders
		 * it as a plain link, which is how each entry deep links into the app's
		 * fragment router. One page load, then instant navigation — the app is
		 * already mounted, so changing the fragment swaps the screen without
		 * re-parsing half a megabyte of Polaris.
		 *
		 * The paths are the Shopify app's own, because the ported pages link to
		 * each other with those literals.
		 */
		foreach ( self::screens() as $screen ) {
			add_submenu_page(
				self::SLUG,
				$screen['title'],
				$screen['title'],
				self::CAPABILITY,
				'admin.php?page=' . self::SLUG . '#' . $screen['path']
			);
		}

		add_action( 'load-' . $hook, array( __CLASS__, 'on_load' ) );
	}

	/**
	 * Screens reachable from the sidebar, beyond the dashboard.
	 *
	 * Must stay in step with APP_ROUTES in admin-app/src/shim/routes.js: same
	 * screens, same order, same titles. This list is the whole navigation —
	 * there is no tab strip above the page — so a screen missing here is a
	 * screen a merchant cannot reach, and an entry pointing at a path the
	 * router does not know renders the not-found state.
	 *
	 * There was a tab strip once, and it hid the problem: three screens were
	 * added to the app and not to this list, and the plugin looked like it was
	 * hiding half of itself in the sidebar while the tabs showed everything.
	 *
	 * `suite-admin` reads routes.js and fails if the two disagree.
	 *
	 * @return array<int,array{title:string,path:string}>
	 */
	private static function screens() {
		$screens = array(
			array(
				'title' => __( 'Audit & Reports', 'clara-accessibility-audit-ai-alt-text' ),
				'path'  => '/Reports',
			),
			array(
				'title' => __( 'AI Image Alt Text', 'clara-accessibility-audit-ai-alt-text' ),
				'path'  => '/AltTags',
			),
			array(
				'title' => __( 'Plans & Licence', 'clara-accessibility-audit-ai-alt-text' ),
				'path'  => '/Pricing',
			),
		);

		/*
		 * Plans & Licence is listed even while the plugin is given away. The
		 * screen shows no prices then — only that everything is free, the
		 * licence field, and the option to delete data on uninstall — and that
		 * last one has to be reachable from the menu.
		 */
		return $screens;
	}

	/**
	 * Runs when the screen is opened, before any output.
	 *
	 * @return void
	 */
	public static function on_load() {
		/*
		 * Mark the document as ours, so the stylesheet can paint the screen's
		 * background on the body rather than on the app's own container.
		 *
		 * WordPress already adds `toplevel_page_accessify`, and that would do —
		 * until the slug changes, at which point the selector stops matching and
		 * nothing says so. A class of our own cannot drift from the screen it
		 * names. `on_load` only runs here, so neither can the filter.
		 */
		add_filter(
			'admin_body_class',
			static function ( $classes ) {
				return trim( $classes . ' clara-audit-admin' );
			}
		);

		/**
		 * Fires as the Clara admin screen loads.
		 */
		do_action( 'clara_audit_admin_screen_load' );
	}

	/**
	 * Print the container the React app mounts into.
	 *
	 * @return void
	 */
	public static function render() {
		if ( ! current_user_can( self::CAPABILITY ) ) {
			wp_die( esc_html__( 'You do not have permission to access this page.', 'clara-accessibility-audit-ai-alt-text' ) );
		}

		// `wrap` is what WordPress hangs admin notices off; the app's stylesheet
		// hides those inside our screen so they cannot break the Polaris layout.
		//
		// The <noscript> is a visible fallback rather than a blank screen if the
		// bundle is missing or blocked — which is exactly when a merchant needs
		// to be told something rather than shown nothing.
		printf(
			'<div class="wrap clara-audit-admin-page"><div id="clara-audit-admin-root"><noscript>%s</noscript></div></div>',
			esc_html__( 'Clara Accessibility Audit & AI Alt Text needs JavaScript enabled.', 'clara-accessibility-audit-ai-alt-text' )
		);
	}

	/**
	 * Whether the current request is the Clara admin screen.
	 *
	 * @param string $hook_suffix Current admin page hook.
	 * @return bool
	 */
	public static function is_our_screen( $hook_suffix ) {
		return is_string( $hook_suffix ) && false !== strpos( $hook_suffix, self::SLUG );
	}
}
