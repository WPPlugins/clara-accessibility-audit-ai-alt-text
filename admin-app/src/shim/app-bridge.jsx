/**
 * Polaris-backed stand-ins for the parts of `@shopify/app-bridge-react` the
 * ported pages use.
 *
 * Vite aliases `@shopify/app-bridge-react` to this file. App Bridge only works
 * inside the Shopify admin iframe, but the three things the pages use it for —
 * the contextual save bar, modals, and toasts — all have direct Polaris
 * equivalents, so the pages can keep calling `shopify.toast.show(...)` and
 * `<SaveBar id="…">` exactly as they do today.
 *
 * The `shopify` object is also published on `window`, because some components
 * reach for the global rather than the hook.
 */

import { Children, isValidElement, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Modal as PolarisModal } from '@shopify/polaris';

import { boot, runtime } from './runtime';

/**
 * Announce a save bar or modal visibility change.
 *
 * These go straight out as DOM events rather than through the runtime bridge:
 * the components that listen are mounted by the pages themselves, wherever they
 * happen to be in the tree, and App Bridge's API is imperative and id-addressed
 * for exactly that reason. Toasts are the exception — Polaris renders those
 * from the app shell, so they do go through the bridge.
 */
function announce(channel, id, visible) {
  window.dispatchEvent(new CustomEvent(channel, { detail: { id, visible } }));
}

/* ------------------------------------------------------------------ *
 * The `shopify` object
 * ------------------------------------------------------------------ */

export const shopify = {
  toast: {
    show(message, options = {}) {
      runtime.showToast(String(message ?? ''), { isError: !!options.isError, ...options });
    },
    hide() {
      runtime.showToast(null);
    },
  },

  saveBar: {
    show(id) {
      announce('clara-audit:savebar', id, true);
    },
    hide(id) {
      announce('clara-audit:savebar', id, false);
    },
    leaveConfirmation: () => Promise.resolve(),
  },

  modal: {
    show(id) {
      announce('clara-audit:modal', id, true);
    },
    hide(id) {
      announce('clara-audit:modal', id, false);
    },
  },

  /*
   * On Shopify these describe the embedding admin. The nearest truthful
   * answers here are the WordPress site's own origin and host, which is what
   * the two places that read them actually want.
   */
  config: {
    shop: boot.siteDomain || '',
    host: boot.siteDomain || '',
    apiKey: '',
  },

  get origin() {
    return boot.siteUrl || window.location.origin;
  },

  /*
   * Shopify's in-admin app review prompt has no WordPress counterpart — the
   * equivalent is sending the merchant to the plugin's wordpress.org review
   * form, which Phase 8 wires up alongside the rest of the review flow.
   * Resolving false matches App Bridge's own "not shown" result, which the
   * callers already handle.
   */
  reviews: {
    request: () => Promise.resolve({ success: false, code: 'unsupported' }),
  },
};

if (typeof window !== 'undefined') {
  window.shopify = shopify;
}

/**
 * The App Bridge hook. Returns the same object as the global.
 */
export function useAppBridge() {
  return shopify;
}

/* ------------------------------------------------------------------ *
 * SaveBar
 * ------------------------------------------------------------------ */

/**
 * The contextual save bar.
 *
 * Used as `<SaveBar id="save-bar">` wrapping plain `<button>` elements
 * carrying App Bridge's own props (`variant="primary"`, a valueless `loading`).
 * Those buttons are read rather than rendered directly, so they come out as
 * Polaris buttons and look like the rest of the screen.
 *
 * Shown and hidden imperatively via `shopify.saveBar.show(id)`, matching App
 * Bridge — the component itself is always mounted.
 */
/**
 * Where the save bar renders.
 *
 * It used to portal to <body> and pin itself to the foot of the viewport,
 * which put it in the one corner Crisp’s launcher also claims. Moving Crisp
 * to the left bought room rather than settling it: two fixed elements at the
 * bottom of the same screen will always be arguing.
 *
 * Sticky at the top settles it, and it has to be a child of
 * `#clara-audit-admin-root` to work. Measured on a real install: nothing
 * between that element and <html> sets overflow, transform, filter or
 * contain — any of which would confine a sticky child to its scroll box —
 * and `document.scrollingElement` is <html>, so the page itself is what
 * scrolls. A probe inserted here stuck at exactly 32px, under the WordPress
 * admin bar, and inherited the content column’s left edge and width for
 * free at every breakpoint. That last part is the real prize: no media
 * queries for the folded menu, because the column already knows.
 *
 * First child, because a sticky element can only stick within its parent,
 * and its parent has to be the thing that scrolls past it.
 *
 * @returns {HTMLElement}
 */
function saveBarSlot() {
  const root = document.getElementById('clara-audit-admin-root');

  // Before the app has mounted there is nowhere better; body still renders.
  if (!root) {
    return document.body;
  }

  let slot = document.getElementById('clara-audit-savebar-slot');

  if (!slot) {
    slot = document.createElement('div');
    slot.id = 'clara-audit-savebar-slot';
    root.insertBefore(slot, root.firstChild);
  }

  return slot;
}

export function SaveBar({ id, children }) {
  const [visible, setVisible] = useState(false);
  const slot = useMemo(saveBarSlot, []);

  useEffect(() => {
    const handler = (event) => {
      if (event.detail?.id !== id) {
        return;
      }

      setVisible(event.detail.visible);
    };

    window.addEventListener('clara-audit:savebar', handler);

    return () => window.removeEventListener('clara-audit:savebar', handler);
  }, [id]);

  if (!visible) {
    return null;
  }

  const buttons = Children.toArray(children).filter(isValidElement);

  // Primary action last, which is where a save bar puts it.
  const ordered = [
    ...buttons.filter((button) => button.props.variant !== 'primary'),
    ...buttons.filter((button) => button.props.variant === 'primary'),
  ];

  return createPortal(
    <div className="clara-audit-savebar" role="region" aria-label="Unsaved changes">
      <span className="clara-audit-savebar__message">Unsaved changes</span>

      <div className="clara-audit-savebar__actions">
        {ordered.map((button, index) => (
          <Button
            key={index}
            variant={button.props.variant === 'primary' ? 'primary' : undefined}
            // App Bridge treats the attribute's presence as true, so it arrives
            // as an empty string rather than a boolean.
            loading={'loading' in button.props}
            disabled={!!button.props.disabled}
            onClick={button.props.onClick}
          >
            {button.props.children}
          </Button>
        ))}
      </div>
    </div>,
    slot
  );
}

/* ------------------------------------------------------------------ *
 * Modal and TitleBar
 * ------------------------------------------------------------------ */

/**
 * App Bridge's modal, backed by Polaris.
 *
 * Opened and closed with `shopify.modal.show(id)` / `.hide(id)`. A `<TitleBar>`
 * child supplies the heading, as it does on Shopify.
 */
/**
 * Turn a `<TitleBar>`'s `<button>` children into Polaris modal footer actions.
 *
 * App Bridge draws those buttons in the modal's footer. Polaris takes them as
 * `primaryAction` / `secondaryActions` props instead, so without this they fall
 * through into the body — which is where they were being drawn: left-aligned
 * inside the content, above an empty stretch of modal.
 *
 * `variant="primary"` picks the primary one, as it does on the save bar above.
 *
 * @param {object} titleBar The TitleBar element, or undefined.
 * @returns {{primaryAction: object|undefined, secondaryActions: object[]|undefined}}
 */
function modalActions(titleBar) {
  const buttons = Children.toArray(titleBar?.props?.children).filter(isValidElement);

  if (!buttons.length) {
    return { primaryAction: undefined, secondaryActions: undefined };
  }

  /*
   * App Bridge treats a bare attribute as true, so `loading` arrives as an
   * empty string; JSX callers pass a real boolean. Both have to mean what they
   * look like, and `loading={false}` must not count as "present".
   */
  const flag = (props, name) => name in props && props[name] !== false && props[name] !== undefined;

  const toAction = (button) => ({
    content: button.props.children,
    onAction: button.props.onClick,
    loading: flag(button.props, 'loading'),
    disabled: flag(button.props, 'disabled'),
  });

  const primary = buttons.find((button) => button.props.variant === 'primary');
  const rest = buttons.filter((button) => button !== primary);

  return {
    primaryAction: primary ? toAction(primary) : undefined,
    secondaryActions: rest.length ? rest.map(toAction) : undefined,
  };
}

export function Modal({ id, children, variant }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const handler = (event) => {
      if (event.detail?.id !== id) {
        return;
      }

      setOpen(event.detail.visible);
    };

    window.addEventListener('clara-audit:modal', handler);

    return () => window.removeEventListener('clara-audit:modal', handler);
  }, [id]);

  const items = Children.toArray(children).filter(isValidElement);
  const titleBar = items.find((child) => child.type === TitleBar);
  const body = items.filter((child) => child.type !== TitleBar);
  const { primaryAction, secondaryActions } = modalActions(titleBar);

  return (
    <PolarisModal
      open={open}
      onClose={() => shopify.modal.hide(id)}
      title={titleBar?.props?.title || ''}
      size={variant === 'large' ? 'large' : undefined}
      primaryAction={primaryAction}
      secondaryActions={secondaryActions}
    >
      <PolarisModal.Section>{body}</PolarisModal.Section>
    </PolarisModal>
  );
}

/**
 * The modal's heading and footer actions. Rendered by `Modal`, never on its own.
 *
 * `title` becomes the heading; `<button>` children become the footer buttons —
 * see `modalActions`. Returns nothing itself, because `Modal` reads its props
 * directly rather than rendering it into the body.
 */
export function TitleBar() {
  return null;
}

export default { useAppBridge, SaveBar, Modal, TitleBar, shopify };
