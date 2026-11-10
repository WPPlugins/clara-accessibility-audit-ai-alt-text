<?php
/**
 * Class autoloader.
 *
 * @package ClaraAudit
 */

defined( 'ABSPATH' ) || exit;

/**
 * Maps `Clara_Audit_Foo_Bar` to `class-clara-audit-foo-bar.php` and looks for it in
 * the plugin's known source directories.
 *
 * A convention-based loader rather than a generated map: the plugin ships as a
 * .zip with no Composer step, and a stale hand-maintained map is a fatal error
 * waiting to happen.
 */
class Clara_Audit_Autoloader {

	/**
	 * Directories searched for class files, relative to includes/.
	 *
	 * Ordered cheapest-first; the loop stops at the first hit.
	 *
	 * @var string[]
	 */
	private static $paths = array(
		'',
		'data/',
		'rest/',
		'services/',
		'admin/',
	);

	/**
	 * Register with the SPL autoload stack.
	 *
	 * @return void
	 */
	public static function register() {
		spl_autoload_register( array( __CLASS__, 'load' ) );
	}

	/**
	 * Resolve and require a class file.
	 *
	 * @param string $class_name Fully qualified class name.
	 * @return void
	 */
	public static function load( $class_name ) {
		if ( 0 !== strpos( $class_name, 'Clara_Audit_' ) ) {
			return;
		}

		$file = 'class-' . str_replace( '_', '-', strtolower( $class_name ) ) . '.php';

		foreach ( self::$paths as $path ) {
			$candidate = CLARA_AUDIT_PLUGIN_DIR . 'includes/' . $path . $file;

			if ( is_readable( $candidate ) ) {
				require_once $candidate;
				return;
			}
		}
	}
}
