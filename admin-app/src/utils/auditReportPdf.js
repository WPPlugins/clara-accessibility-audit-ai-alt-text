/**
 * The PDF report generator, loaded on demand.
 *
 * The Shopify app imports jsPDF straight into its Audit and Reports pages. Here
 * the generator lives in its own bundle (`assets/build/pdf.js`, built from
 * `src/pdf/`), because ~380KB of PDF library on every wp-admin page load is a
 * poor trade for two download buttons.
 *
 * The ported pages import `downloadAuditReportPdf` from this path and call it
 * exactly as they do on Shopify; the difference is that the first call fetches
 * the bundle before doing the work. Both call sites already `await` it and show
 * a "Generating…" state, so the extra round trip lands inside a spinner that
 * was there anyway.
 */

import { boot } from '../shim/runtime';

/** The in-flight (or settled) load, so concurrent callers share one request. */
let loading = null;

/**
 * Ensure `window.ClaraAuditPdf` exists.
 *
 * @return {Promise<object>} The generator namespace.
 */
function loadGenerator() {
  if (window.ClaraAuditPdf) {
    return Promise.resolve(window.ClaraAuditPdf);
  }

  if (loading) {
    return loading;
  }

  const src = boot.assets?.pdf;

  if (!src) {
    return Promise.reject(
      new Error('The PDF generator is not available in this build. Run `npm run build`.')
    );
  }

  loading = new Promise((resolve, reject) => {
    /*
     * A script tag rather than `import()`: the bundle is a classic script that
     * assigns a global, and keeping it out of the module graph is what stops
     * the admin bundle from being pulled in a second time under a different URL.
     */
    const tag = document.createElement('script');

    tag.src = src;
    tag.async = true;

    tag.onload = () => {
      if (window.ClaraAuditPdf) {
        resolve(window.ClaraAuditPdf);

        return;
      }

      // The file loaded but did not define the global — a stale or truncated
      // build. Say that, rather than failing later inside the generator.
      reject(new Error('The PDF generator loaded but did not initialise.'));
    };

    tag.onerror = () => {
      // Let a later attempt try again: the usual cause is a transient network
      // failure or a caching plugin mid-purge, not a permanently broken file.
      loading = null;

      reject(new Error('Could not load the PDF generator.'));
    };

    document.head.appendChild(tag);
  });

  return loading;
}

/**
 * Build and download a PDF of one audit report.
 *
 * @param {object} report The report as stored, in WAVE's shape.
 * @return {Promise<void>}
 */
export async function downloadAuditReportPdf(report) {
  const generator = await loadGenerator();

  return generator.downloadAuditReportPdf(report);
}

export default downloadAuditReportPdf;
