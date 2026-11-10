/**
 * The WordPress REST client the shims talk to.
 */

import { boot } from './runtime';

/**
 * A failed REST call, carrying errors in the shape Inertia's `useForm` expects.
 */
export class ApiError extends Error {
  constructor(status, payload) {
    super(payload?.message || `Request failed (${status})`);

    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
    this.errors = extractErrors(payload);
  }
}

/**
 * Normalise a WordPress REST error into Inertia's `{ field: message }` map.
 *
 * WordPress reports validation failures as
 * `{ code, message, data: { params: { field: 'why' } } }`, which is close
 * enough to rearrange rather than teach every page about.
 */
function extractErrors(payload) {
  if (!payload) {
    return {};
  }

  if (payload.errors && typeof payload.errors === 'object') {
    return payload.errors;
  }

  if (payload.data?.params && typeof payload.data.params === 'object') {
    return payload.data.params;
  }

  return payload.message ? { error: payload.message } : {};
}

/**
 * Look up an endpoint URL published by PHP.
 *
 * Endpoints arrive as finished URLs rather than a base plus paths: with plain
 * permalinks WordPress serves the REST API as `?rest_route=/…`, and joining a
 * base to a path would emit a second `?` on every one of those sites.
 */
export function endpointUrl(name) {
  return boot.endpoints?.[name] || '';
}

/**
 * Append a query string to a URL that may already carry one.
 */
export function appendParams(url, params) {
  if (!params) {
    return url;
  }

  const query = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') {
      return;
    }

    if (Array.isArray(value)) {
      query.append(key, value.join(','));

      return;
    }

    /*
     * A date filter can hand `router.get` real Date objects.
     * `String(date)` produces "Mon Sep 14 2026 00:00:00 GMT+0500 (…)", which a
     * server can only parse by luck; ISO is unambiguous and carries the offset,
     * so PHP can resolve it back to the calendar day the merchant clicked.
     */
    query.append(key, value instanceof Date ? value.toISOString() : String(value));
  });

  const serialised = query.toString();

  if (!serialised) {
    return url;
  }

  return `${url}${url.includes('?') ? '&' : '?'}${serialised}`;
}

/**
 * Ask WordPress for a fresh REST nonce.
 *
 * Core registers `wp_ajax_rest-nonce`, which authenticates on the login cookie
 * alone and prints a new `wp_rest` nonce. That is the whole point: the cookie
 * outlives the nonce, so it is what we still have when the nonce has expired.
 *
 * No jQuery and no Heartbeat. Subscribing to `heartbeat-tick` is the documented
 * route and it would mean pulling jQuery plus the heartbeat script onto this
 * screen to poll every fifteen seconds against the chance the nonce has aged
 * out — a cost every page load pays for a case that happens once a day at most.
 * This pays nothing until the moment it is needed.
 */
async function freshNonce() {
  const base = boot.adminUrl ? boot.adminUrl.split('admin.php')[0] : '/wp-admin/';

  const response = await fetch(`${base}admin-ajax.php?action=rest-nonce`, {
    credentials: 'same-origin',
    headers: { Accept: 'text/plain' },
  });

  if (!response.ok) {
    return '';
  }

  const nonce = (await response.text()).trim();

  // A logged-out session answers with core's "0", not a nonce.
  return /^[a-f0-9]{8,20}$/i.test(nonce) ? nonce : '';
}

/**
 * Whether a failure is the nonce having aged out rather than a real refusal.
 */
function isStaleNonce(status, payload) {
  return 403 === status && 'rest_cookie_invalid_nonce' === payload?.code;
}

/**
 * One round trip.
 */
async function request(url, { method, params, body }) {
  const response = await fetch(appendParams(url, params), {
    method,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-WP-Nonce': boot.nonce || '',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await response.text();

  let payload = null;

  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    // A PHP notice or a security plugin's HTML block can land here. Keep the
    // raw body so the thrown error says something more useful than "failed".
    payload = { message: text.slice(0, 200) };
  }

  return { ok: response.ok, status: response.status, payload };
}

/**
 * Call the plugin's REST API as the signed-in administrator.
 *
 * The nonce is what proves this is the logged-in user acting deliberately —
 * every admin route checks both it and the `manage_options` capability, so a
 * request without it is rejected server side, not just hidden in the UI.
 *
 * It is also perishable. A `wp_rest` nonce dies with the session tick, twelve
 * to twenty-four hours, and sooner if the same user signs in somewhere else.
 * This is exactly the screen somebody leaves open in a tab — it polls while an
 * alt-text queue drains — and after expiry every save, every audit and every
 * poll came back 403 and was reported as a generic failure. The fix that
 * mattered was noticing: one retry with a fresh nonce, and only for the one
 * error code that means the nonce and nothing else.
 */
export async function apiFetch(url, { method = 'GET', params, body } = {}) {
  if (!url) {
    throw new ApiError(0, { message: 'This screen is not available yet.' });
  }

  let result = await request(url, { method, params, body });

  if (!result.ok && isStaleNonce(result.status, result.payload)) {
    const nonce = await freshNonce();

    if (nonce) {
      boot.nonce = nonce;

      // Once. A second failure is a real refusal — the user signed out, or
      // lost the capability — and retrying it forever would hide that.
      result = await request(url, { method, params, body });
    }
  }

  if (!result.ok) {
    throw new ApiError(result.status, result.payload);
  }

  return result.payload;
}
