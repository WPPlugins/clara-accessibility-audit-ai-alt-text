/**
 * The bridge between the React tree and the module-level shim APIs.
 *
 * Inertia's `router` and App Bridge's `shopify` are plain objects, not hooks —
 * page code calls `router.visit(...)` and `shopify.toast.show(...)` from
 * anywhere, including outside a component. They still need to reach React
 * state that lives inside the app shell.
 *
 * `App.jsx` registers its handlers here on mount; every module-level API in the
 * shims dispatches through this object. Before registration the handlers are
 * inert no-ops rather than undefined, so a call during module evaluation is a
 * silent miss instead of a crash.
 */

/** Everything PHP handed to the page. */
export const boot = typeof window !== 'undefined' && window.claraAuditBoot ? window.claraAuditBoot : {};

export const runtime = {
  /** Navigate to an in-app path such as '/AltTags'. */
  navigate: () => {},
  /** Re-fetch the current page's props; resolves with the new props. */
  refetchProps: async () => ({}),
  /** Current page props. */
  getProps: () => ({}),
  /** Current in-app path. */
  getUrl: () => '/',

  showToast: () => {},
  showSaveBar: () => {},
  hideSaveBar: () => {},
  showModal: () => {},
  hideModal: () => {},
};

/**
 * Called once by the app shell with real implementations.
 *
 * @param {Partial<typeof runtime>} handlers
 */
export function register(handlers) {
  Object.assign(runtime, handlers);
}

/*
 * Event bus.
 *
 * Only 'navigate' is used today. Unsubscribing has to work both by return
 * value and by passing the original callback back to `router.off`.
 */
const listeners = new Map();

export function on(event, callback) {
  if (!listeners.has(event)) {
    listeners.set(event, new Set());
  }

  listeners.get(event).add(callback);

  return () => off(event, callback);
}

export function off(event, callback) {
  listeners.get(event)?.delete(callback);
}

export function emit(event, detail) {
  listeners.get(event)?.forEach((callback) => {
    try {
      callback({ detail });
    } catch (error) {
      // A misbehaving listener must not stop navigation.
      console.error('[Clara] listener error', error);
    }
  });
}
