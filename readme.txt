=== Clara Accessibility Audit & AI Alt Text Generator – WCAG Checker ===
Contributors: usmanfromwixpa
Tags: accessibility, accessibility checker, alt text, ai alt text, wcag
Requires at least: 6.0
Tested up to: 7.1
Requires PHP: 7.4
Stable tag: 1.0.2
License: GPL-2.0-or-later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Find WCAG accessibility issues on your pages and write AI alt text for your whole Media Library. Free, no front-end script, no visitor data.

== Description ==

**Clara finds the accessibility problems on your WordPress pages, and fixes the most common one for you: images with no alt text.**

Audit a page, see every issue next to the element it was found on, and let AI describe the images in your Media Library. All from your dashboard, with no account, no API key and nothing added to your public pages.

### 🔍 Accessibility audits that show you where to look

- **Audit any page in one click** – Enter the address of a public page on your site and get a full report within a minute.
- **Every issue, pinpointed** – Errors, contrast failures, heading and structure problems, alerts and ARIA issues, each listed with the element it was found on.
- **Accessibility score** – Every report gets a score, so you can see at a glance which pages need work first.
- **Saved report history** – Every audit is kept. Search by address, filter by score or date, and follow a page's progress over time.
- **PDF reports** – Download any report as a PDF to send to your developer, client or team.

### 🖼️ AI alt text for your whole Media Library

- **See what is missing** – Clara lists the images in your Media Library and counts the ones with no alt text.
- **One image or hundreds** – Describe a single image, a selection, or every image at once. Clara queues them and works through the list for you.
- **Short, useful descriptions** – The AI writes a concise description of what each picture shows, the kind a screen reader user needs.
- **You stay in control** – Review and edit any description, or regenerate one you are not happy with. Images that already have alt text are skipped.
- **Saved where WordPress keeps it** – Alt text goes into each image's own alt field, so your theme and page builder use it straight away, and it stays if you ever remove the plugin.

### ✅ Why site owners choose Clara

- **Free, with unlimited credits** – No paid tier, no trial, no card. Every install currently gets unlimited audits and AI alt text.
- **Nothing added to your front end** – No widget, no overlay and no script on your public pages, so your site stays exactly as fast as it is.
- **No visitor tracking** – Clara collects nothing about the people who visit your site.
- **Nothing is sent until you ask** – Activating Clara or opening its screens contacts nobody. Data leaves your site only when you run an audit or generate alt text.
- **Your reports stay yours** – Reports are stored in your own database, and deleting the plugin keeps them unless you choose otherwise.
- **Made for the WordPress dashboard** – A clean, modern interface that sits right next to your other tools.

### ♿ Honest about compliance

No plugin can make a website compliant with WCAG, the ADA or the European Accessibility Act on its own, so be wary of any that promises it. Clara shows you exactly what to fix and takes care of missing alt text; the rest of the work happens in your pages. Clara makes that work faster to start and easier to track.

### 💬 Friendly support

Questions or ideas? Press **Contact us** inside the plugin to chat with us, or post in the [support forum](https://wordpress.org/support/plugin/clara-accessibility-audit-ai-alt-text/). We read every message.

### ⭐ Enjoying Clara?

A [review on WordPress.org](https://wordpress.org/support/plugin/clara-accessibility-audit-ai-alt-text/reviews/#new-post) helps other site owners find the plugin, and takes a minute.

== External services ==

Clara uses services run by Accessify (accessify.app), the plugin's author. Nothing is sent anywhere when you activate the plugin or open its screens. What is sent, when, and why:

**1. AI alt text — api.accessify.app**

Used only when you press "Generate with AI" on the AI Image Alt Text screen, for the images you chose. For each image, one of WordPress's own smaller copies is sent — never the original upload — together with the instruction to describe it. Your site's address, the plugin's site ID and version, and your licence key if you have entered one, travel in the request headers so the work can be metered against your account.

**2. Accessibility audits — audit.accessify.app**

Used only when you run an audit. The address of the page you chose is sent; the service fetches that page as a visitor would and returns the report, which is stored on your site. Only public pages of your own site can be audited.

**3. Licensing — api.accessify.app**

Used only if you enter a licence key. Your key and your site's address are sent so the plan can be checked, and re-checked about once a day. If the service cannot be reached, your plan keeps working for a fortnight rather than being switched off.

**4. Support chat — Crisp (client.crisp.chat)**

Accessify's support chat, provided by Crisp (crisp.chat). **Nothing is loaded from Crisp until you press a "Contact us" button** — opening the plugin's screens contacts nobody. When you do press it, Crisp receives what a support chat needs to answer you: your site's name and address, the administration email WordPress has on file, and which plan you are on, together with the details any browser sends (IP address, user agent). It is used on this plugin's admin screens only, and never for a user who cannot manage options.

To remove it, add this to `wp-config.php`:

`define( 'CLARA_AUDIT_DISABLE_SUPPORT_CHAT', true );`

or filter it in a theme or plugin:

`add_filter( 'clara_audit_support_chat', '__return_false' );`

With it off, nothing is loaded from Crisp and the "Contact us" links open a pre-filled email instead.

Crisp terms: https://crisp.chat/en/terms/ — Crisp privacy: https://crisp.chat/en/privacy/

Accessify terms: https://accessify.app/terms — Accessify privacy: https://accessify.app/privacy

Post content, visitor data and WordPress user accounts are never sent to any of these services.

== Data stored on your site ==

Two tables in your own database: saved audit reports, and the record of alt text Clara has written. The most recent 200 audit reports are kept and older ones are removed by a daily maintenance job; to keep a different number:

`add_filter( 'clara_audit_reports_kept', function () { return 500; } );`

Return `0` to keep every report.

Alt text itself is stored where WordPress stores it, in each image's own alt field, so it stays whatever you do with the plugin.

**Deleting the plugin keeps your settings and reports** unless you tick the option to delete them on the Plans & Licence screen first. Deleting and reinstalling is a common way to fix a broken update and should not cost you your history. On a multisite network, deleting a site also deletes this plugin's tables for that site.

**Sites that deploy from source** can set the licence key in `wp-config.php` instead of typing it into the admin:

`define( 'CLARA_AUDIT_LICENSE_KEY', 'your-key' );`

The service addresses can be overridden the same way, with
`CLARA_AUDIT_CLOUD_API` and `CLARA_AUDIT_AUDIT_API` — for example to point a staging site at a staging environment.

== Source code ==

The admin screens are a React application. What WordPress loads is the built bundle in `assets/build/`, which is minified.

The source it is built from ships **inside this plugin**, under `admin-app/`, along with the build configuration and a lockfile pinning every dependency:

* `admin-app/src/` — the application
* `admin-app/package.json` and `package-lock.json` — the exact dependency tree
* `admin-app/vite.config.js` and `vite.pdf.config.js` — the build

To rebuild the bundles from that source, with Node 18 or newer:

`cd admin-app && npm ci && npm run build`

All bundled libraries are GPL-compatible: React, Shopify Polaris, i18next, jsPDF and Tailwind are MIT.

The PHP is not built and needs no toolchain — it is exactly what runs.

== Installation ==

1. In your WordPress dashboard, go to **Plugins → Add New Plugin**.
2. Search for **Clara accessibility audit**.
3. Click **Install Now**, then **Activate**. No account and no API key are needed.
4. Open **Clara Accessibility** in the admin menu.
5. Go to **Audit & Reports** and audit your home page, or to **AI Image Alt Text** to see which images in your Media Library have no alt text and describe them with **Generate with AI**.

To install manually, upload the plugin zip under **Plugins → Add New Plugin → Upload Plugin** and activate it.

== Frequently Asked Questions ==

= Do I need an account or an API key? =

No. Install and activate the plugin and everything works straight away. Clara never asks you to sign up.

= Is it really free? =

Yes. There is no paid tier, no trial and nothing to buy, and every install currently has unlimited audits and AI alt text. If paid plans are ever introduced, this page will say so before anything changes.

= Will it slow down my site? =

No. Clara adds nothing to your public pages: no widget, no overlay, no script. It only runs in your dashboard, when you ask it to.

= Does this make my site ADA or WCAG compliant? =

No, and be wary of any plugin that says it does. Compliance is a property of your content, your markup and your design. Clara helps you find problems and fix missing alt text; the rest of the fixing happens in your own pages.

= What does an audit check? =

Errors such as missing form labels and missing alternative text, contrast failures, heading and structure problems, and ARIA issues. Each finding comes with the element it was found on, so it can be located and fixed.

= Can it audit a page that is private, local or behind a login? =

No. The audit service fetches the page as a visitor would, so the page has to be reachable from the public internet. No credits are used for a page it cannot reach.

= Where is the alt text stored? =

In WordPress's own alt text field for each image, the same place you would type it by hand. Themes and page builders pick it up as usual, and it stays if you remove the plugin.

= Will it overwrite alt text I wrote myself? =

Not unless you ask it to. Images that already have alt text are skipped, and regenerating one is a choice you make for that image.

= What happens to my data if I delete the plugin? =

Nothing is removed unless you tick the option asking for it. Alt text written by the plugin is stored in WordPress's own field, so it survives regardless.

= How do I get help? =

Press **Contact us** inside the plugin to chat with us, or post in the [support forum](https://wordpress.org/support/plugin/clara-accessibility-audit-ai-alt-text/) here on WordPress.org.

== Screenshots ==

1. AI alt text for your whole Media Library: see which images have none, then describe one, a few, or all of them.
2. An accessibility report: a score, the issues counted by type, and each issue tied to the element it was found on.
3. Every audit is saved: search and filter your reports, and download any of them as a PDF.
4. The dashboard: your latest audit score and how much of your Media Library has alt text.
5. How it works: audit a page, spot images with no alt text, and describe them with AI.

== Changelog ==

= 1.0.2 =
* Support chats started from Clara are now labelled as coming from the WordPress plugin, so our team can find and answer them sooner.

= 1.0.1 =
* The search box on the reports screen now gives an example from your own site.
* The tooltip on a report's score now says it is the accessibility score, and no longer adds a horizontal scrollbar to the screen.

= 1.0.0 =
* First release.

== Upgrade Notice ==

= 1.0.2 =
Support chats are now labelled as coming from the WordPress plugin.

= 1.0.1 =
Small wording and layout fixes on the audit report screens.

= 1.0.0 =
First release.
