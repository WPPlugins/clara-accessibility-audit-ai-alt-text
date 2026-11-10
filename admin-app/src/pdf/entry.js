/**
 * Entry point for the separately built PDF bundle.
 *
 * jsPDF and its autotable plugin are ~380KB of JavaScript that exist to serve
 * two buttons: "Download" on a finished audit, and "Download" on a row of the
 * reports table. Putting them in the admin bundle would make every site owner
 * who opens the dashboard pay for a library they may never invoke.
 *
 * So they are built on their own, into `assets/build/pdf.js`, and fetched the
 * first time someone actually asks for a PDF — see `src/utils/auditReportPdf.js`.
 *
 * This is a classic script, not a module: it attaches one function to `window`
 * and nothing imports it. That also sidesteps the double-evaluation trap the
 * admin bundle has to avoid (see the `inlineDynamicImports` note in
 * vite.config.js) — a classic script loaded twice is merely wasteful, whereas a
 * module graph loaded under two URLs produces two copies of React.
 */

import { downloadAuditReportPdf } from './generator.js';

window.ClaraAuditPdf = { downloadAuditReportPdf };
