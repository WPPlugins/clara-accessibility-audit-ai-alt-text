import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],

  resolve: {
    alias: {
      /*
       * The page components are ports of the Shopify app's, and the point of
       * this build is that they stay ports — the same JSX, with the same import
       * lines, so a fix on either side can be carried across by reading a diff.
       *
       * Aliasing the two Shopify-only packages to local shims is what makes
       * that possible. `import { useForm, router } from '@inertiajs/react'`
       * resolves to an implementation backed by the WordPress REST API, and
       * `@shopify/app-bridge-react` to Polaris equivalents of the save bar,
       * modal and toast. Neither package is installed, and neither should be.
       */
      '@inertiajs/react': path.resolve(here, 'src/shim/inertia.jsx'),
      '@shopify/app-bridge-react': path.resolve(here, 'src/shim/app-bridge.jsx'),

      /*
       * axios is aliased for the same reason, not to avoid the dependency.
       * `ReusableCard` calls `axios.get('/check-app-embed')` — a Laravel path,
       * relative to whatever page it runs on. Real axios would send that to
       * /wp-admin/check-app-embed and get a 404, without a nonce.
       */
      axios: path.resolve(here, 'src/shim/axios.js'),

      '@': path.resolve(here, 'src'),
    },
  },

  build: {
    // Straight into the directory the plugin enqueues from. The build output is
    // committed: WordPress.org users install a zip, not a toolchain.
    outDir: path.resolve(here, '../assets/build'),
    emptyOutDir: true,

    // Fixed filenames so the PHP side can enqueue without reading a manifest;
    // the plugin version is the cache buster.
    rollupOptions: {
      input: path.resolve(here, 'src/main.jsx'),
      output: {
        entryFileNames: 'admin.js',
        assetFileNames: 'admin.[ext]',

        /*
         * A classic script, not an ES module.
         *
         * `wp_enqueue_script()` emits `<script src="…">` with no `type`, so a
         * module bundle is parsed as a classic script and dies on its own
         * `export` statement before a single line runs — the screen renders the
         * <noscript> fallback and nothing else. A real WordPress install is
         * what found this; the dev harness had been injecting the bundle with
         * `script.type = 'module'` and so never reproduced how WordPress loads
         * it.
         *
         * Nothing here needs module semantics: `inlineDynamicImports` below
         * means there is one file and no import graph. WordPress 6.5 added
         * `wp_enqueue_script_module()`, but the plugin supports 6.0.
         */
        format: 'iife',
        name: 'ClaraAuditAdmin',

        /*
         * One JavaScript file. No split chunks — this is a correctness
         * requirement here, not a preference.
         *
         * A split chunk imports the entry by relative path (`./admin.js`), with
         * no query string. WordPress enqueues the entry as `admin.js?ver=1.0.0`.
         * The browser treats those as two different module URLs and evaluates
         * the entry twice, so the page ends up with two copies of React and the
         * second one throws "invalid hook call" the moment a lazily imported
         * component mounts. The ported Widget Settings screen lazy-loads its
         * live preview, so that is not hypothetical.
         *
         * The alternatives are hashed filenames plus a manifest, or dropping
         * `?ver=` and losing cache busting. Inlining costs ~12KB against a
         * bundle that is already mostly Polaris, and removes the failure mode
         * entirely.
         */
        inlineDynamicImports: true,
      },
    },

    // One stylesheet, so Polaris and our own rules load together or not at all.
    cssCodeSplit: false,

    sourcemap: false,
    target: 'es2020',
  },
});
