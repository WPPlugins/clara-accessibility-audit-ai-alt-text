/**
 * The slice of axios the ported components use, backed by the WordPress REST API.
 *
 * Vite aliases `axios` to this file, for the same reason it aliases
 * `@inertiajs/react`: the ported components call Laravel paths
 * (`axios.get('/check-app-embed')`), and rewriting those calls would make the
 * components stop being ports.
 *
 * Real axios would send that request to `/check-app-embed` relative to the
 * wp-admin page — a 404 — and without the nonce WordPress would reject it even
 * if the path existed. This resolves the path through the same route map the
 * Inertia shim uses and attaches the nonce.
 *
 * Only `get` and `post` are implemented, and only the axios surface the
 * components touch: a promise resolving to `{ data }`. Adding more belongs here
 * rather than in a component.
 */

import { ApiError, apiFetch, endpointUrl } from './api';
import { resolveRequest } from './routes';

/**
 * Turn a Laravel-style path into the REST URL that answers it, together with
 * any parameters the path itself carries.
 *
 * `/audit-reports/42` is the case that needs the second half: on Shopify the id
 * is a path segment, and here it has to become `?id=42`, because the endpoint
 * URLs PHP publishes are finished strings with nowhere to append a segment.
 */
function resolve(url) {
  const { endpoint, params } = resolveRequest(url);
  const target = endpointUrl(endpoint);

  if (target) {
    return { target, params };
  }

  // An absolute URL is passed through; anything else is a path this build does
  // not know about yet, and calling it would 404 at a confusing moment.
  return { target: /^https?:\/\//i.test(url) ? url : '', params: {} };
}

async function request(method, url, body, params) {
  const { target, params: fromPath } = resolve(url);

  if (!target) {
    throw new ApiError(404, { message: `No Clara endpoint is mapped to "${url}".` });
  }

  // An explicit `config.params` wins: a caller that names a parameter means it.
  const data = await apiFetch(target, { method, body, params: { ...fromPath, ...params } });

  // axios resolves with a response object; the components only read `.data`.
  return { data, status: 200 };
}

const axios = {
  get: (url, config = {}) => request('GET', url, undefined, config.params),
  post: (url, body, config = {}) => request('POST', url, body, config.params),
  put: (url, body, config = {}) => request('PUT', url, body, config.params),
  delete: (url, config = {}) => request('DELETE', url, undefined, config.params),
};

export default axios;
export { axios };
