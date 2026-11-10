/**
 * Keep the WordPress admin sidebar in step with the app's route.
 *
 * The sidebar is the app's only navigation — there is no tab strip above the
 * page, because repeating eight links WordPress already draws down the side is
 * how a plugin ends up with two navigations that can disagree.
 *
 * Which makes this necessary rather than cosmetic. WordPress renders the
 * submenu once, on the server, with `current` on whichever entry matched the
 * request. Every entry here is the same `admin.php?page=clara-audit` with a
 * different fragment, so moving between screens never reloads the page and that
 * highlight is frozen wherever it landed: open the Dashboard, click Reports,
 * and the sidebar goes on insisting you are on the Dashboard.
 *
 * With a tab strip above the page that was untidy. As the only navigation it is
 * a screen that cannot tell you where you are.
 *
 * The classes and the attribute are WordPress's own — `current` on both the
 * link and its `li`, `aria-current="page"` on the link — so the entry picks up
 * the theme the admin colour scheme already defines for it, whatever that is.
 */

/**
 * Mark the sidebar entry for `path`, and unmark the rest.
 *
 * @param {string} path In-app path, e.g. '/Reports' or '/'.
 */
export function highlightAdminMenu(path) {
  if (typeof document === 'undefined') {
    return;
  }

  const links = document.querySelectorAll('#adminmenu .wp-submenu a[href*="page=clara-audit"]');

  if (!links.length) {
    return;
  }

  // The dashboard's entry is the bare page URL — the submenu link WordPress
  // generates for the parent menu item — so it carries no fragment at all.
  const wanted = '/' === path ? '' : path;

  links.forEach((link) => {
    const href = link.getAttribute('href') || '';
    const hash = href.indexOf('#');
    const current = (-1 === hash ? '' : href.slice(hash + 1)) === wanted;

    /*
     * `toggle` rather than assigning className: these elements also carry
     * `wp-first-item`, and on some screens classes from other plugins.
     */
    link.classList.toggle('current', current);
    link.parentElement?.classList.toggle('current', current);

    if (current) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
}
