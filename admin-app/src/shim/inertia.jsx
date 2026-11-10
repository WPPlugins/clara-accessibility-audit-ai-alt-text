/**
 * A WordPress-backed implementation of the parts of `@inertiajs/react` the
 * ported pages use.
 *
 * Vite aliases `@inertiajs/react` to this file, so a page copied across from
 * the Shopify app keeps its original import line and behaves the same. What
 * changes underneath: Inertia's server-rendered page props become a REST fetch,
 * and its form posts become REST posts carrying a nonce.
 *
 * Implemented here because the pages use them:
 *   usePage, useForm, router.visit/get/post/reload/on/off, Link, Head
 *
 * Deliberately absent: Inertia's asset versioning, partial-reload `only` on the
 * wire (honoured as a full re-fetch), file-upload progress, and SSR. If a page
 * turns out to need one, add it here rather than editing the page.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import { runtime, on as busOn, off as busOff } from './runtime';
import { ApiError, apiFetch, endpointUrl } from './api';
import { resolveFormEndpoint } from './routes';

/* ------------------------------------------------------------------ *
 * usePage
 * ------------------------------------------------------------------ */

export const PageContext = createContext({ props: {}, url: '/', component: '' });

/**
 * The current page's props, path and component name.
 */
export function usePage() {
  return useContext(PageContext);
}

/* ------------------------------------------------------------------ *
 * useForm
 * ------------------------------------------------------------------ */

/**
 * Inertia's form helper.
 *
 * @param {object} initialData Initial field values.
 */
export function useForm(initialData = {}) {
  const [data, setDataState] = useState(initialData);
  const [errors, setErrors] = useState({});
  const [processing, setProcessing] = useState(false);
  const [wasSuccessful, setWasSuccessful] = useState(false);
  const [recentlySuccessful, setRecentlySuccessful] = useState(false);

  const defaults = useRef(initialData);
  const transform = useRef((values) => values);

  /**
   * Inertia accepts three call shapes, and the ported pages use all of them:
   * `setData('key', value)`, `setData({ ...fields })` and
   * `setData(previous => next)`.
   */
  const setData = useCallback((keyOrValues, maybeValue) => {
    if (typeof keyOrValues === 'function') {
      setDataState((previous) => keyOrValues(previous));

      return;
    }

    if (typeof keyOrValues === 'string') {
      setDataState((previous) => ({ ...previous, [keyOrValues]: maybeValue }));

      return;
    }

    setDataState((previous) => ({ ...previous, ...keyOrValues }));
  }, []);

  const submit = useCallback(
    async (method, url, options = {}) => {
      const endpoint = endpointUrl(resolveFormEndpoint(url));

      setProcessing(true);
      setErrors({});
      setWasSuccessful(false);
      options.onStart?.();

      try {
        const payload = transform.current(data);
        const result = await apiFetch(endpoint, { method, body: payload });

        // A successful save is the new baseline, so isDirty goes quiet.
        defaults.current = payload;

        setWasSuccessful(true);
        setRecentlySuccessful(true);
        window.setTimeout(() => setRecentlySuccessful(false), 2000);

        /*
         * The pages read `page.props.flash.message` — Laravel's
         * redirect-back-with-flash, which is what the Shopify controllers
         * return. Rebuild that shape from the REST body so the callbacks
         * copied across from those pages keep working unchanged.
         */
        options.onSuccess?.({
          props: {
            flash: {
              status: result?.status ?? 'success',
              message: result?.message ?? '',
            },
            ...(result?.props || {}),
          },
        });
      } catch (error) {
        const formErrors = error instanceof ApiError ? error.errors : { error: error.message };

        setErrors(formErrors);
        options.onError?.(formErrors);
      } finally {
        setProcessing(false);
        options.onFinish?.();
      }
    },
    [data]
  );

  return {
    data,
    setData,
    errors,
    processing,
    wasSuccessful,
    recentlySuccessful,

    hasErrors: Object.keys(errors).length > 0,
    isDirty: JSON.stringify(data) !== JSON.stringify(defaults.current),

    post: useCallback((url, options) => submit('POST', url, options), [submit]),
    put: useCallback((url, options) => submit('PUT', url, options), [submit]),
    patch: useCallback((url, options) => submit('PATCH', url, options), [submit]),
    delete: useCallback((url, options) => submit('DELETE', url, options), [submit]),
    get: useCallback((url, options) => submit('GET', url, options), [submit]),

    transform: useCallback((callback) => {
      transform.current = callback;
    }, []),

    setDefaults: useCallback((values) => {
      defaults.current = values ?? data;
    }, [data]),

    reset: useCallback((...fields) => {
      if (fields.length === 0) {
        setDataState(defaults.current);

        return;
      }

      setDataState((previous) => {
        const next = { ...previous };

        fields.forEach((field) => {
          next[field] = defaults.current[field];
        });

        return next;
      });
    }, []),

    setError: useCallback((keyOrErrors, message) => {
      setErrors((previous) =>
        typeof keyOrErrors === 'string'
          ? { ...previous, [keyOrErrors]: message }
          : { ...previous, ...keyOrErrors }
      );
    }, []),

    clearErrors: useCallback(() => setErrors({}), []),
  };
}

/* ------------------------------------------------------------------ *
 * router
 * ------------------------------------------------------------------ */

/**
 * Re-fetch a page's props, optionally with query parameters.
 *
 * This is what `router.get('/Reports', { page })` means here:
 * the Shopify app re-renders the same Inertia page with new server props, and
 * the equivalent is asking that page's endpoint again.
 */
async function fetchPage(url, params = {}, options = {}) {
  options.onStart?.();

  try {
    const props = await runtime.refetchProps(url, params);

    options.onSuccess?.({ props });

    return props;
  } catch (error) {
    const errors = error instanceof ApiError ? error.errors : { error: error.message };

    options.onError?.(errors);

    return null;
  } finally {
    options.onFinish?.();
  }
}

export const router = {
  visit(url, options = {}) {
    runtime.navigate(url, options);
  },

  get(url, params = {}, options = {}) {
    return fetchPage(url, params, options);
  },

  post(url, params = {}, options = {}) {
    const endpoint = endpointUrl(resolveFormEndpoint(url));

    options.onStart?.();

    return apiFetch(endpoint, { method: 'POST', body: params })
      .then((result) => {
        options.onSuccess?.({
          props: {
            flash: {
              status: result?.status ?? 'success',
              message: result?.message ?? '',
            },
          },
        });

        return result;
      })
      .catch((error) => {
        options.onError?.(error instanceof ApiError ? error.errors : { error: error.message });

        return null;
      })
      .finally(() => options.onFinish?.());
  },

  /**
   * Re-fetch the current page.
   *
   * Inertia's `only: [...]` asks the server for a subset of props. There is no
   * wire-level equivalent here, so the whole page is re-fetched — the same
   * result, at the cost of a slightly larger response.
   */
  reload(options = {}) {
    return fetchPage(runtime.getUrl(), {}, options);
  },

  on: busOn,
  off: busOff,
};

/* ------------------------------------------------------------------ *
 * Link and Head
 * ------------------------------------------------------------------ */

/**
 * An in-app link.
 *
 * Renders a real anchor with a fragment href so middle-click and
 * copy-link-address behave, while a plain click navigates without a reload.
 */
export function Link({ href = '/', children, onClick, ...rest }) {
  const handleClick = (event) => {
    onClick?.(event);

    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) {
      return;
    }

    event.preventDefault();
    runtime.navigate(href);
  };

  return (
    <a href={`#${href}`} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}

/**
 * Inertia's `<Head>`.
 *
 * Only the title is honoured — the admin screen's document head belongs to
 * WordPress, and injecting meta tags into it from a plugin screen would be
 * both pointless and rude.
 */
export function Head({ title }) {
  useEffect(() => {
    if (!title) {
      return undefined;
    }

    const previous = document.title;
    document.title = title;

    return () => {
      document.title = previous;
    };
  }, [title]);

  return null;
}

export default { usePage, useForm, router, Link, Head };
