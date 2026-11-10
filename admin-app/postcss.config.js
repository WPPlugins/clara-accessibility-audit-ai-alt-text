/**
 * Keep the admin stylesheet off WordPress's own interface.
 *
 * styles.css is written scoped already. What was not is everything it brings
 * in: Polaris ships a document-level base — `html, body { … }`, `body {
 * background }`, `h1…h6, p { margin: 0 }`, `* { box-sizing }`, a styled page
 * scrollbar — and on this screen that restyled WordPress's admin menu, admin
 * bar and notices along with the app. Tailwind's utilities are bare class
 * names (`.fixed`, `.block`) that WordPress also uses. wordpress.org asks that
 * a plugin's CSS not be able to reach the dashboard's own interface.
 *
 * So every rule that does not already name this plugin is confined to the
 * app's root, and to Polaris's portal container, which is where modals and
 * popovers render.
 *
 * The confinement is `:where(…)`, which adds nothing to specificity. Prefixing
 * with a plain `#clara-audit-admin-root` would raise every Polaris and Tailwind
 * rule by an id and quietly beat the overrides in styles.css that were written
 * to outrank a single Polaris class — the save bar's button colours first.
 * With `:where`, every rule keeps exactly the weight it had; it simply no
 * longer matches outside the app.
 *
 * Three kinds of selector are treated differently:
 *
 *   - `html` and `body` rules are retargeted onto the root itself rather than a
 *     descendant of it. The root plays the document's part for the app, and its
 *     own rules in styles.css still win where they disagree, as before.
 *   - A leading `[dir=…]` or `[lang=…]` stays in front. Those attributes live on
 *     <html>, outside the root, so `[dir=rtl] .x` has to read
 *     `[dir=rtl] :where(root) .x` — scoped the other way round it would never
 *     match, and the app would lose its right-to-left layout in an RTL admin.
 *   - `:root` blocks are left alone. They hold only Polaris's design tokens,
 *     custom properties that style nothing until something asks for them.
 */

import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

const ROOT = '#clara-audit-admin-root';
const SCOPE = `:where(${ROOT}, #PolarisPortalsContainer)`;
const DOCUMENT = `:where(${ROOT})`;

function scopeSelector(selector) {
  const s = selector.trim();

  if (s === '' || s === ':root' || s.includes('clara-audit') || s.includes('PolarisPortalsContainer')) {
    return s;
  }

  const documentAttribute = s.match(/^((?:html)?\[(?:dir|lang)\b[^\]]*\])(?:\s+(.*))?$/);

  if (documentAttribute) {
    const [, attribute, rest] = documentAttribute;

    return rest ? `${attribute} ${SCOPE} ${rest}` : `${attribute} ${DOCUMENT}`;
  }

  const documentLevel = s.match(/^(?:html|body)(?![\w-])(.*)$/);

  if (documentLevel) {
    return `${DOCUMENT}${documentLevel[1]}`;
  }

  return `${SCOPE} ${s}`;
}

function insideKeyframes(rule) {
  for (let node = rule.parent; node; node = node.parent) {
    if (node.type === 'atrule' && /keyframes$/i.test(node.name)) {
      return true;
    }
  }

  return false;
}

const scopeToAdminRoot = () => ({
  postcssPlugin: 'clara-audit-scope-to-admin-root',
  Rule(rule) {
    if (rule.claraAuditScoped || insideKeyframes(rule)) {
      return;
    }

    rule.selectors = rule.selectors.map(scopeSelector);
    rule.claraAuditScoped = true;
  },
});
scopeToAdminRoot.postcss = true;

export default {
  // Tailwind first, so the utilities it generates are scoped like the rest.
  plugins: [tailwindcss, autoprefixer, scopeToAdminRoot],
};
