/**
 * Route table, and the Laravel-path to REST-endpoint translation.
 *
 * The ported pages navigate and submit using the Shopify app's own paths —
 * `router.visit('/Pricing')`, `post('/alt-tags/generate')`. Keeping those
 * literals working is what lets the page components stay ports rather than
 * rewrites, so the mapping lives here instead of in the pages.
 */

import Dashboard from '../pages/Dashboard/Dashboard.jsx';
import ReportsHistory from '../pages/ReportsHistory/ReportsHistory.jsx';
import Audit from '../pages/Audit/Audit.jsx';
import Pricing from '../pages/Pricing/Pricing.jsx';
import AltTags from '../pages/AltTags/AltTags.jsx';

import DashboardSkeleton from '../assets/SkeltonComponents/Dashboard.jsx';
import ReportsSkeleton from '../assets/SkeltonComponents/Reports.jsx';
import PricingSkeleton from '../assets/SkeltonComponents/Pricing.jsx';
import AltTagSkeleton from '../assets/SkeltonComponents/AltTag.jsx';
import AuditSkeleton from '../assets/SkeltonComponents/Audit.jsx';

import { boot } from './runtime';

/**
 * Whether this install is being offered anything to buy.
 *
 * Read from the boot payload rather than from a build-time flag, because the
 * answer belongs to the server: it is derived from CLARA_AUDIT_COMPLIMENTARY_PLAN,
 * which a site can change in wp-config.php without rebuilding the bundle.
 *
 * Defaults to visible, so a payload that somehow lacks the key shows the screen
 * rather than hiding it — a missing pricing page is harder to notice than an
 * extra one.
 */
export function pricingVisible() {
  return boot.shared?.pricingVisible !== false;
}

/**
 * In-app routes, addressed by the same paths the Shopify app uses.
 *
 * The paths are the Shopify ones on purpose: the ported pages contain
 * `router.visit('/Pricing')` and `<Link href="/Reports">` literals, and
 * matching them here is what keeps those pages ports rather than rewrites.
 *
 * The order is the sidebar's: Dashboard, then the two things this plugin does,
 * then plans.
 *
 * `endpoint` names a key in `boot.endpoints`; the shell fetches it on
 * navigation and hands the result to the page as its props, which is how
 * Inertia supplies props on the server side.
 *
 * `hidden` keeps a route reachable without giving it a tab — the Shopify nav
 * does not list every route either.
 *
 * `skeleton` is what the shell draws while that endpoint is in flight, in
 * place of the generic eight-lines-of-body-text one in App.jsx. Every route
 * has one.
 *
 * The field stays optional. A route added later without one still renders.
 *
 * A path with no entry here renders the not-found state rather than a blank
 * page.
 */
export const APP_ROUTES = [
  {
    path: '/',
    name: 'dashboard',
    title: 'Dashboard',
    endpoint: 'dashboard',
    component: Dashboard,
    skeleton: DashboardSkeleton,
  },
  {
    path: '/Reports',
    name: 'reports',
    title: 'Audit & Reports',
    endpoint: 'auditReports',
    component: ReportsHistory,
    skeleton: ReportsSkeleton,
  },
  {
    path: '/AltTags',
    name: 'alt-tags',
    title: 'AI Image Alt Text',
    endpoint: 'altTags',
    component: AltTags,
    skeleton: AltTagSkeleton,
  },
  {
    /*
     * Listed even while the plugin is given away: the screen then shows no
     * prices, only the licence field and the option to delete data on
     * uninstall, which has to be reachable.
     */
    path: '/Pricing',
    name: 'pricing',
    title: 'Plans & Licence',
    endpoint: 'license',
    component: Pricing,
    skeleton: PricingSkeleton,
  },
  {
    /*
     * The scanner on its own. Nothing links here — "Audit & Reports" opens the
     * table and embeds the scanner inside it. Kept reachable so a bookmarked
     * #/Audit opens the scanner rather than "page not found".
     */
    path: '/Audit',
    name: 'audit',
    title: 'Audit',
    endpoint: 'audit',
    component: Audit,
    skeleton: AuditSkeleton,
    hidden: true,
  },
];

/**
 * Routes a merchant can reach from the navigation.
 *
 * There is no tab strip — the WordPress sidebar is the navigation, built from
 * `Clara_Audit_Admin_Menu::screens()`, and `suite-admin` reads this file to check
 * the two lists still agree. `hidden` therefore means "no sidebar entry": today
 * that is /Audit, which the Reports screen embeds rather than links to.
 */
export const NAV_ROUTES = APP_ROUTES.filter((route) => !route.hidden);

/**
 * Paths the ported pages submit to, mapped onto REST endpoints.
 *
 * Every save in the Shopify app is a POST to one of these Laravel routes.
 */
export const FORM_ENDPOINTS = {
  '/store/resources': 'storeResources',
  '/audit-reports/delete': 'auditReportDelete',
  '/audit/run': 'runAudit',
  '/license': 'license',
  '/data-removal': 'dataRemoval',
  '/alt-tags/images': 'altTagImages',
  '/alt-tags/usage': 'altTagUsage',
  '/alt-tags/generate': 'altTagGenerate',
  '/alt-tags/process': 'altTagProcess',
  '/alt-tags/update': 'altTagUpdate',
};

/**
 * Paths that carry an id in the path itself.
 *
 * `capture` names the query parameters to pull out of the match, because the
 * endpoint URLs published by PHP are finished strings — on a site with plain
 * permalinks `boot.endpoints.auditReport` is `?rest_route=/…/audit/report`, and
 * there is no path segment left to append an id to.
 */
const DYNAMIC_ENDPOINTS = [
  {
    pattern: /^\/audit-reports\/(\d+)$/,
    endpoint: 'auditReport',
    capture: (match) => ({ id: match[1] }),
  },
];

/**
 * Normalise a path for lookup: strip any query string and trailing slash.
 */
function normalise(path) {
  const clean = String(path || '/').split('?')[0];

  return clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
}

/**
 * Find the route for an in-app path.
 */
export function resolveRoute(path) {
  const wanted = normalise(path).toLowerCase();

  return APP_ROUTES.find((route) => normalise(route.path).toLowerCase() === wanted) || null;
}

/**
 * Resolve a path the ported components call into an endpoint and its parameters.
 *
 * @param {string} path A Laravel-style path, e.g. `/audit-reports/42`.
 * @return {{endpoint: string, params: object}}
 */
export function resolveRequest(path) {
  const clean = normalise(path);
  const withSlash = clean.startsWith('/') ? clean : `/${clean}`;

  const dynamic = DYNAMIC_ENDPOINTS.find((entry) => entry.pattern.test(withSlash));

  if (dynamic) {
    return {
      endpoint: dynamic.endpoint,
      params: dynamic.capture(dynamic.pattern.exec(withSlash)),
    };
  }

  if (FORM_ENDPOINTS[clean]) {
    return { endpoint: FORM_ENDPOINTS[clean], params: {} };
  }

  if (FORM_ENDPOINTS[withSlash]) {
    return { endpoint: FORM_ENDPOINTS[withSlash], params: {} };
  }

  // Falls back to matching an app route, so `router.get('/Reports', …)` —
  // which re-fetches a page's props rather than submitting a form — resolves.
  return { endpoint: resolveRoute(withSlash)?.endpoint || '', params: {} };
}

/**
 * Find the endpoint name a form submission should go to.
 */
export function resolveFormEndpoint(path) {
  return resolveRequest(path).endpoint;
}

/**
 * Read the current in-app path out of the address bar.
 *
 * The admin screen is one WordPress page, so routes live in the fragment:
 * `admin.php?page=clara-audit#/AltTags`. That keeps navigation instant
 * without WordPress needing a rewrite rule per screen.
 */
export function currentPath() {
  const hash = window.location.hash.replace(/^#/, '');

  return hash.startsWith('/') ? hash : '/';
}
