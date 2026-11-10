/**
 * The admin shell.
 *
 * Plays the part Inertia's `createInertiaApp` plays in the Shopify app: it owns
 * the current route, fetches that route's props from the REST API, and renders
 * the page component inside the Polaris providers. Everything module-level in
 * the shims dispatches back here through `runtime`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppProvider,
  Banner,
  BlockStack,
  Frame,
  Page,
  SkeletonBodyText,
  SkeletonPage,
  Toast,
} from '@shopify/polaris';
import enTranslations from '@shopify/polaris/locales/en.json';
import { I18nextProvider } from 'react-i18next';

import i18n from './i18n';
import { PageContext } from './shim/inertia.jsx';
import { apiFetch, endpointUrl } from './shim/api';
import { currentPath, resolveRoute } from './shim/routes';
import { boot, emit, register, runtime } from './shim/runtime';
import { highlightAdminMenu } from './shim/admin-menu';
import Sprites from './assets/SvgSprites/svg.jsx';

/**
 * Subscribe to fragment changes.
 *
 * The whole admin app lives on one WordPress screen, so the fragment is the
 * route — see `currentPath()`.
 */
function useHashPath() {
  const [path, setPath] = useState(currentPath);

  useEffect(() => {
    const onChange = () => setPath(currentPath());

    window.addEventListener('hashchange', onChange);

    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  return path;
}

/*
 * Two strings Polaris writes for Shopify and this plugin cannot use.
 *
 * `Polaris.ResourceList.allItemsSelected` and `selectAllItems` both end in
 * "in your store", and they are what the Alt Text screen’s IndexTable would
 * put above a selection once it is told it has more rows than it is showing.
 * `hasMoreItems` is not set there today, so neither has ever appeared — which
 * is exactly why this is worth pinning now rather than discovering later,
 * from a merchant, that a WordPress plugin called their media library a shop.
 *
 * AppProvider merges an array of dictionaries left to right, so this replaces
 * the two keys and leaves the other several hundred alone.
 */
const polarisOverrides = {
  Polaris: {
    ResourceList: {
      allItemsSelected: 'All {itemsLength}+ {resourceNamePlural} on your site are selected',
      selectAllItems: 'Select all {itemsLength}+ {resourceNamePlural} on your site',
    },
  },
};

export default function App() {
  const path = useHashPath();
  const route = useMemo(() => resolveRoute(path), [path]);

  /*
   * Props are stored with the path they were fetched for.
   *
   * Inertia swaps the component and its props in one step. Here they arrive a
   * network round trip apart, so without the path stamp the render between
   * "route changed" and "props arrived" hands the new page the previous page's
   * props — which, for two screens whose props have different shapes, is a
   * crash rather than a flicker.
   */
  const [page, setPage] = useState({ path: null, props: {} });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [toast, setToast] = useState(null);

  // Read by callbacks registered into the runtime bridge, which are created
  // once and must not close over a stale route.
  const pathRef = useRef(path);
  const pageRef = useRef(page);

  pathRef.current = path;
  pageRef.current = page;

  /**
   * Fetch a route's props. This is the REST equivalent of Inertia's server
   * handing props to a page.
   */
  const loadProps = useCallback(async (targetPath, params = {}) => {
    const target = resolveRoute(targetPath);

    if (!target?.endpoint) {
      setPage({ path: targetPath, props: {} });
      setLoadError(null);
      setLoading(false);

      return {};
    }

    setLoading(true);
    setLoadError(null);

    try {
      const result = await apiFetch(endpointUrl(target.endpoint), { params });
      const next = result?.props ?? result ?? {};

      setPage({ path: targetPath, props: next });

      return next;
    } catch (error) {
      setLoadError(error.message);
      setPage({ path: targetPath, props: {} });

      throw error;
    } finally {
      setLoading(false);
    }
  }, []);

  /*
   * Move Polaris's portal container out to <body>.
   *
   * Every popover, tooltip and modal is rendered into `#PolarisPortalsContainer`
   * and given `position: absolute` with coordinates measured against the
   * *document* — PositionedOverlay takes a viewport rect and adds the scroll
   * offset back. That is only correct while the container has no positioned
   * ancestor, which is true in a Polaris app whose root is a child of <body>,
   * and false here: AppProvider mounts inside `#clara-audit-admin-root`, which
   * sits inside wp-admin's `#wpwrap` — and `#wpwrap` is `position: relative`.
   *
   * Every popover therefore opened 32px low, `#wpwrap`'s own distance from the
   * top of the document. The audit screen's page list was the visible symptom.
   *
   * The first attempt was to pin wp-admin's wrappers static instead, which
   * worked and broke `#wpfooter` — WordPress positions that absolutely against
   * `#wpwrap`, so it came loose and floated over the page. Re-parenting the one
   * container is the smaller change: wp-admin keeps its own layout, and React
   * is unaffected because it renders *into* this node by reference, never
   * caring where the node itself lives.
   */
  useEffect(() => {
    const portal = document.getElementById('PolarisPortalsContainer');

    if (portal && portal.parentElement !== document.body) {
      document.body.appendChild(portal);
    }
  }, []);

  /* Register the bridge the module-level shims dispatch through. */
  useEffect(() => {
    register({
      navigate: (target) => {
        const next = String(target || '/');

        // Assigning the same fragment fires no hashchange, so re-fetch by hand
        // rather than leaving a "navigate to where I already am" silently dead.
        if (currentPath() === next) {
          loadProps(next);

          return;
        }

        window.location.hash = next;
      },

      refetchProps: (target, params) => loadProps(target || pathRef.current, params),

      getProps: () => pageRef.current.props,
      getUrl: () => pathRef.current,

      showToast: (message, options = {}) =>
        setToast(message === null ? null : { message, isError: !!options.isError }),
    });
  }, [loadProps]);

  /* Load props whenever the route changes, and tell listeners we moved. */
  useEffect(() => {
    loadProps(path).catch(() => {
      // Surfaced through loadError; nothing further to do here.
    });

    emit('navigate', { page: { url: path } });

    /*
     * The WordPress sidebar is this app's only navigation, and it was rendered
     * on the server before any of this ran — so the highlight has to be moved
     * from here. See shim/admin-menu.js.
     */
    highlightAdminMenu(path);
  }, [path, loadProps]);

  const pageContext = useMemo(
    () => ({ props: { ...boot.shared, ...page.props }, url: path, component: route?.name || '' }),
    [page.props, path, route]
  );

  const PageComponent = route?.component;

  /*
   * The placeholder for this route, if it has one. See APP_ROUTES.
   */
  const PageSkeleton = route?.skeleton;

  // Props must belong to the route being rendered — see the note on `page`.
  const ready = route && !loadError && !loading && page.path === path && PageComponent;

  /*
   * Inertia's persistent-layout convention: a page can carry a static `layout`
   * that wraps it. The ported pages end with
   * `Page.layout = (page) => <Layout>{page}</Layout>`, so honouring it here is
   * what keeps those last lines working unchanged.
   */
  const renderPage = () => {
    const element = <PageComponent {...pageContext.props} />;

    return typeof PageComponent.layout === 'function' ? PageComponent.layout(element) : element;
  };

  return (
    <AppProvider i18n={[enTranslations, polarisOverrides]}>
      <I18nextProvider i18n={i18n}>
        <Frame>
          <PageContext.Provider value={pageContext}>
            {/*
              WORDPRESS: no tab strip.

              The Shopify app's own header hides its navigation and lets the
              Shopify admin's sidebar do the work, via App Bridge's NavMenu.
              WordPress draws the same sidebar from Clara_Audit_Admin_Menu, so a
              strip of tabs above the page repeated all eight links a few
              pixels away — two navigations describing the same app, which is
              also two that can disagree. The sidebar highlight is moved by
              shim/admin-menu.js instead.
            */}

            {!route && (
              <Page>
                <Banner tone="warning" title="Page not found">
                  <p>
                    There is no Clara screen at <code>{path}</code>.
                  </p>
                </Banner>
              </Page>
            )}

            {route && loadError && (
              <Page>
                <Banner tone="critical" title="Could not load this screen">
                  <BlockStack gap="200">
                    <p>{loadError}</p>
                    <p>
                      Reload the page, and if it keeps happening check that this plugin's REST
                      routes are reachable.
                    </p>
                  </BlockStack>
                </Banner>
              </Page>
            )}

            {route && !loadError && !ready && (
              PageSkeleton ? (
                <PageSkeleton />
              ) : (
                <SkeletonPage primaryAction>
                  <SkeletonBodyText lines={8} />
                </SkeletonPage>
              )
            )}

            {ready && renderPage()}

            {/* The icon sprite the summary and plan cards reference by id. */}
            <Sprites />

            {toast && (
              <Toast content={toast.message} error={toast.isError} onDismiss={() => setToast(null)} />
            )}
          </PageContext.Provider>
        </Frame>
      </I18nextProvider>
    </AppProvider>
  );
}
