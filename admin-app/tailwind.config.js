/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{js,jsx}'],

  /*
   * No preflight.
   *
   * Tailwind's reset assumes it owns the document. Here it would land on top of
   * wp-admin's own styles and underneath Polaris's, and all three would fight
   * over buttons, inputs and headings. The ported pages only ever use utility
   * classes — flex, spacing, a couple of sizes — so the reset buys nothing and
   * costs the entire admin screen's layout.
   */
  corePlugins: {
    preflight: false,
  },

  theme: {
    extend: {},
  },

  plugins: [],
};
