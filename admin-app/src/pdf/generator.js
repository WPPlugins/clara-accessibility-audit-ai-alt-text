import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

// Brand blue used for text-bearing surfaces (header band, table headers).
// A slightly deeper shade of the logo blue so white text meets WCAG AA
// contrast (~5.2:1) — important since this is an accessibility tool.
const BRAND_BLUE = [37, 99, 235];

// Plain-language explanation for each WAVE issue code, so a non-technical
// reader understands what the issue actually means.
const ISSUE_INFO = {
  label_missing:
    "A form field has no label, so people using screen readers may not know what to type.",
  label_multiple: "A form field has more than one label, which can be confusing.",
  label_orphaned: "A label isn't connected to any form field.",
  button_empty:
    "A button has no readable text, so its purpose isn't clear to assistive technology.",
  link_empty: "A link has no text, so users can't tell where it leads.",
  link_skip_broken: "A 'skip to main content' link is broken.",
  heading_empty: "A heading is empty, which can confuse page navigation.",
  alt_missing: "An image is missing alternative text that describes it.",
  alt_link_missing: "An image used as a link has no alternative text.",
  alt_spacer_missing: "A spacer image is missing (empty) alternative text.",
  alt_input_missing: "An image button is missing alternative text.",
  alt_area_missing: "A clickable area of an image map has no alternative text.",
  contrast:
    "The text color is too close to its background, making it hard to read for people with low vision.",
  alt_duplicate:
    "Nearby images share the same alternative text, which is usually redundant.",
  alt_long: "The alternative text is very long. Keep it short and meaningful.",
  alt_redundant: "The alternative text just repeats nearby visible text.",
  alt_suspicious: "The alternative text may not be meaningful (e.g. a file name).",
  link_redundant: "Two side-by-side links point to the same place.",
  link_internal_broken: "An in-page link points to a section that doesn't exist.",
  title_redundant:
    "Title (tooltip) text simply repeats the visible text and adds little value.",
  title_invalid: "Title text is being used in a way that doesn't help users.",
  fieldset_missing: "A group of related form fields isn't grouped properly.",
  region_missing: "The page has no defined regions to help navigation.",
  text_small: "Some text is very small and may be hard to read.",
  text_justified: "Justified text can create uneven spacing that's hard to read.",
  tabindex: "A custom tab order is set, which can confuse keyboard navigation.",
  underline: "Underlined text can be mistaken for a link.",
};

// What each top-level category means, in plain language.
const CATEGORY_INFO = {
  error: {
    title: "Errors",
    color: [220, 38, 38],
    blurb:
      "The most important problems to fix. These can stop people who use screen readers, keyboards, or other assistive tools from using parts of your page.",
    fallback: "An accessibility problem that should be fixed.",
    empty: "Great — no errors were found on this page.",
  },
  contrast: {
    title: "Contrast Errors",
    color: [220, 38, 38],
    blurb:
      "Text that may be hard to read because its color is too close to the background. This mainly affects people with low vision.",
    fallback: "Text here may be hard to read due to low color contrast.",
    empty: "Great — all text had enough contrast.",
  },
  alert: {
    title: "Alerts",
    color: [217, 119, 6],
    blurb:
      "Not necessarily errors, but worth a quick review to make sure they don't cause problems for your visitors.",
    fallback: "Something here is worth reviewing for accessibility.",
    empty: "No alerts to review.",
  },
  feature: {
    title: "Accessibility Features",
    color: [22, 163, 74],
    blurb:
      "Good news — these are helpful accessibility features already present on your page.",
    fallback: "A helpful accessibility feature found on your page.",
    empty: "No accessibility features were detected.",
  },
  structure: {
    title: "Page Structure",
    color: BRAND_BLUE,
    blurb:
      "These describe how your content is organized (headings, lists, regions). Good structure helps everyone navigate your page.",
    fallback: "An element that defines your page structure.",
    empty: "No structural elements to display.",
  },
  aria: {
    title: "ARIA (Screen-reader Support)",
    color: [139, 92, 246],
    blurb:
      "ARIA is extra code that helps screen readers understand your page. These are mostly technical and handled by a developer.",
    fallback: "An ARIA attribute that supports screen readers.",
    empty: "No ARIA attributes to display.",
  },
};

/**
 * Build a clean, plain-language PDF report directly from the WAVE report data
 * (programmatic layout — not a screenshot, and no raw CSS selectors except the
 * clearly-labelled "Locations on page" block). Triggers a browser download.
 */
export async function downloadAuditReportPdf(report) {
  if (!report || !report.statistics) return;

  const INK = [31, 41, 55];
  const MUTED = [107, 114, 128];
  const GREEN = [22, 163, 74];
  const AMBER = [217, 119, 6];
  const RED = [220, 38, 38];

  const stats = report.statistics;
  const score = Number(stats.score) || 0;
  const verdict =
    score > 80
      ? {
          label: "Good",
          color: GREEN,
          note: "Your site follows most accessibility best practices, with a few things left to improve.",
        }
      : score > 60
      ? {
          label: "Needs improvement",
          color: AMBER,
          note: "Your site has several accessibility issues that may affect some visitors. Fixing them will help.",
        }
      : {
          label: "Needs attention",
          color: RED,
          note: "Your site has accessibility issues that likely make it hard for some visitors to use. We recommend fixing these soon.",
        };

  const doc = new jsPDF("p", "mm", "a4");
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageWidth - margin * 2;

  // ---------- Header (brand blue) ----------
  // No logo: the report is the site owner's document, and the only brand it
  // carries is the plugin's name in the footer.
  doc.setFillColor(BRAND_BLUE[0], BRAND_BLUE[1], BRAND_BLUE[2]);
  doc.rect(0, 0, pageWidth, 30, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(255, 255, 255);
  doc.text("Website Accessibility Report", margin, 14);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  const urlText = doc.splitTextToSize(stats.pageurl || "", contentW - 60);
  doc.text(urlText[0] || "", margin, 21);
  doc.text(`Generated ${new Date().toLocaleDateString()}`, pageWidth - margin, 21, {
    align: "right",
  });

  let y = 40;

  // ---------- Score panel ----------
  doc.setDrawColor(229, 231, 235);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, contentW, 26, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(28);
  doc.setTextColor(verdict.color[0], verdict.color[1], verdict.color[2]);
  doc.text(`${score}%`, margin + 9, y + 17);
  doc.setFontSize(12);
  doc.setTextColor(INK[0], INK[1], INK[2]);
  doc.text(`Accessibility score: ${verdict.label}`, margin + 40, y + 9);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
  doc.text(doc.splitTextToSize(verdict.note, contentW - 46), margin + 40, y + 15);
  y += 33;

  // ---------- Intro line ----------
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
  doc.text(
    doc.splitTextToSize(
      "This report checks how easy your website is to use for people with disabilities. Below is a plain-language summary, followed by the details for each area.",
      contentW
    ),
    margin,
    y
  );
  y += 12;

  // ---------- At a glance cards ----------
  const wave = stats.wave;
  const summary = [
    { n: wave.error.count, label: "Errors", desc: "Critical to fix", color: RED },
    { n: wave.contrast.count, label: "Contrast", desc: "Hard-to-read text", color: RED },
    { n: wave.alert.count, label: "Alerts", desc: "Worth reviewing", color: AMBER },
    { n: wave.feature.count, label: "Features", desc: "Good practices found", color: GREEN },
    { n: wave.structure.count, label: "Structure", desc: "Page organization", color: BRAND_BLUE },
    { n: wave.aria.count, label: "ARIA", desc: "Screen-reader support", color: [139, 92, 246] },
  ];

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(INK[0], INK[1], INK[2]);
  doc.text("At a glance", margin, y);
  y += 4;

  const gap = 4;
  const cardW = (contentW - gap * 2) / 3;
  const cardH = 22;
  summary.forEach((s, i) => {
    const col = i % 3;
    const rowi = Math.floor(i / 3);
    const x = margin + col * (cardW + gap);
    const cy = y + rowi * (cardH + gap);
    doc.setDrawColor(229, 231, 235);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, cy, cardW, cardH, 2, 2, "FD");
    doc.setFillColor(s.color[0], s.color[1], s.color[2]);
    doc.rect(x, cy, 2, cardH, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.text(String(s.n), x + 7, cy + 11);
    doc.setFontSize(9);
    doc.text(s.label, x + 7, cy + 16);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text(s.desc, x + 7, cy + 20);
  });
  y += cardH * 2 + gap + 10;

  // ---------- Detailed sections ----------
  const order = ["error", "contrast", "alert", "feature", "structure", "aria"];
  order.forEach((key) => {
    const category = report.categories[key];
    const info = CATEGORY_INFO[key];
    if (!category || !info) return;
    const items = Object.values(category.items || {});

    if (y > pageHeight - 46) {
      doc.addPage();
      y = 20;
    }

    // Section heading + accent bar
    doc.setFillColor(info.color[0], info.color[1], info.color[2]);
    doc.rect(margin, y - 4, 2.5, 7, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12.5);
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.text(info.title, margin + 5, y + 1);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text(
      `${category.count} ${category.count === 1 ? "item" : "items"}`,
      pageWidth - margin,
      y + 1,
      { align: "right" }
    );
    y += 8;

    // Blurb explaining the category
    doc.setFontSize(8.5);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    const blurb = doc.splitTextToSize(info.blurb, contentW);
    doc.text(blurb, margin, y);
    y += blurb.length * 4 + 4;

    const isPositive = key === "feature";
    const body = [];
    if (items.length === 0) {
      body.push([
        {
          content: info.empty,
          colSpan: 2,
          styles: { textColor: GREEN, fontStyle: "italic" },
        },
      ]);
    } else {
      items.forEach((item) => {
        const places = item.count ?? (item.selectors ? item.selectors.length : 0);
        body.push([
          { content: item.description || "Issue", styles: { fontStyle: "bold", textColor: INK, fillColor: [243, 246, 250] } },
          { content: `${places}`, styles: { halign: "center", textColor: MUTED, fillColor: [243, 246, 250] } },
        ]);
        const explanation = ISSUE_INFO[item.id] || info.fallback;
        body.push([
          {
            content: explanation,
            colSpan: 2,
            styles: { textColor: MUTED, fontSize: 8, cellPadding: { top: 0.5, right: 2, bottom: item.selectors && item.selectors.length ? 1 : 2.5, left: 2 } },
          },
        ]);
        // Where to find each occurrence on the page (for the developer).
        if (item.selectors && item.selectors.length) {
          const MAX = 30;
          const shown = item.selectors.slice(0, MAX);
          let locText =
            "Locations on page:\n" + shown.map((s) => "- " + s).join("\n");
          if (item.selectors.length > MAX) {
            locText += `\n...and ${item.selectors.length - MAX} more`;
          }
          body.push([
            {
              content: locText,
              colSpan: 2,
              styles: {
                font: "courier",
                fontSize: 7.5,
                textColor: [51, 65, 85],
                fillColor: [241, 245, 249],
                cellPadding: { top: 2, right: 3, bottom: 3, left: 4 },
              },
            },
          ]);
        }
      });
    }

    autoTable(doc, {
      startY: y,
      head: [["What we found", isPositive ? "Count" : "Places"]],
      body,
      theme: "plain",
      margin: { left: margin, right: margin },
      styles: { fontSize: 9.5, cellPadding: { top: 2, right: 2, bottom: 1.5, left: 2 }, valign: "top", overflow: "linebreak" },
      headStyles: {
        fillColor: [BRAND_BLUE[0], BRAND_BLUE[1], BRAND_BLUE[2]],
        textColor: [255, 255, 255],
        fontStyle: "bold",
        fontSize: 8.5,
      },
      columnStyles: {
        0: { cellWidth: "auto" },
        1: { cellWidth: 22, halign: "center" },
      },
    });
    y = doc.lastAutoTable.finalY + 11;
  });

  // ---------- What to do next ----------
  if (y > pageHeight - 50) {
    doc.addPage();
    y = 20;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12.5);
  doc.setTextColor(INK[0], INK[1], INK[2]);
  doc.text("What to do next", margin, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
  const steps = [
    "1.  Start with Errors and Contrast — these have the biggest impact on your visitors.",
    "2.  Review the Alerts and decide which ones apply to your content.",
    "3.  Share this report with your developer, and run the audit again after each fix to confirm it.",
  ];
  steps.forEach((step) => {
    const lines = doc.splitTextToSize(step, contentW);
    doc.text(lines, margin, y);
    y += lines.length * 5 + 2;
  });

  // ---------- Footer ----------
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(229, 231, 235);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(156, 163, 175);
    doc.text("Generated by Clara Accessibility Audit & AI Alt Text", margin, pageHeight - 7);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin, pageHeight - 7, {
      align: "right",
    });
  }

  const safeName = (stats.pageurl || "report")
    .replace(/^https?:\/\//, "")
    .replace(/[^a-z0-9]/gi, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  doc.save(`accessibility-report-${safeName}.pdf`);
}
