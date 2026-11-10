import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * jsPDF's `output('pdfobjectnewwindow')` loads PDFObject from cdnjs when no
 * `pdfObjectUrl` option is passed. This plugin never calls that output type —
 * the report is saved with `doc.save()` — but the address still ships inside
 * the bundle, and wordpress.org does not allow a plugin to carry code that
 * loads scripts from a CDN. The literal is blanked as jsPDF is bundled, so
 * pdf.js holds no remote address; `suite-admin` scans the built bundles and
 * fails if this one, or any other, comes back.
 */
const PDFOBJECT_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdfobject/2.1.1/pdfobject.min.js';

function stripPdfObjectCdn() {
  let replaced = 0;

  return {
    name: 'clara-audit-strip-pdfobject-cdn',
    transform(code, id) {
      if (!id.includes('/node_modules/jspdf/') || !code.includes(PDFOBJECT_CDN)) {
        return null;
      }

      replaced += 1;

      return { code: code.split(PDFOBJECT_CDN).join(''), map: null };
    },
    buildEnd() {
      if (replaced === 0) {
        this.warn('jsPDF no longer contains the PDFObject CDN address this config blanks — check the built pdf.js for a new one.');
      }
    },
  };
}

/**
 * The PDF report generator, built on its own.
 *
 * jsPDF plus its autotable plugin come to roughly 380KB — about a quarter of
 * the admin bundle — and serve exactly two download buttons. Building them
 * separately means a merchant only pays for them if they ask for a PDF.
 *
 * Output is an IIFE, not a module, on purpose: it assigns `window.ClaraAuditPdf`
 * and is injected as a plain `<script>` at the moment of the first download, so
 * it never joins the admin bundle's module graph.
 */
export default defineConfig({
  plugins: [stripPdfObjectCdn()],

  build: {
    outDir: path.resolve(here, '../assets/build'),

    // The admin build owns this directory and clears it; this one runs second
    // and must add to it rather than wipe what is already there.
    emptyOutDir: false,

    lib: {
      entry: path.resolve(here, 'src/pdf/entry.js'),
      formats: ['iife'],
      name: 'ClaraAuditPdfBundle',
      fileName: () => 'pdf.js',
    },

    sourcemap: false,
    target: 'es2020',
  },
});
