/**
 * Crisp live chat, and what stands in for it when it is switched off.
 *
 * The Shopify app loads Crisp on every admin page and the Wix app does the
 * same, from `extensions/dashboard/hooks/use-crisp.ts`. The ported audit screen
 * calls it to open a pre-written support conversation, pushing onto
 * `window.$crisp` directly.
 *
 * Both paths below define `window.$crisp` before any page component runs, which
 * is why `main.jsx` imports this module for its side effect rather than for an
 * export. A bare `$crisp.push(...)` against an undefined global does not merely
 * lose the message — it throws and takes the screen down.
 *
 * **Chat on** — `window.$crisp` is a plain array, the shape Crisp's own `l.js`
 * expects to find and replace with the real client. Commands pushed before the
 * vendor script lands are queued rather than dropped, so a "Contact us" click
 * on the first paint still works.
 *
 * **Chat off** — the array is replaced by an object with the same `push`, which
 * turns the same calls into a pre-filled email. This is the path when a site
 * sets `CLARA_AUDIT_DISABLE_SUPPORT_CHAT` or filters `clara_audit_support_chat`
 * off, and it is why those four call sites need no branch of their own.
 *
 * On loading a third party into wp-admin: Crisp is admin-only — it is never
 * enqueued on the front end, so no visitor to the site meets it — it is
 * disclosed in readme.txt as wordpress.org requires, and a site can turn it
 * off in one line without editing the plugin. The script itself is held back
 * until the browser is idle: it is support chat, not app functionality, and
 * letting it compete with the admin bundle for the main thread only makes the
 * first render slower.
 *
 * ---------------------------------------------------------------------------
 * Nothing loads until a merchant asks for support
 * ---------------------------------------------------------------------------
 *
 * The script used to be scheduled as soon as a Clara screen opened, on
 * the reasoning that a persistent bubble is how support works on the Shopify
 * and Wix apps and that a merchant who has to find a button first is a
 * merchant who does not ask. The note here said so, and said that if review
 * ever raised it, holding the script back until a click was the whole change.
 *
 * Review raised it, on guideline 7:
 *
 *   > Plugins may not contact external servers without _explicit_ and
 *   > authorized consent. This is commonly done via an 'opt in' method.
 *
 * And that reading is right — opening a settings screen is not consent to
 * hand a third party the site's name, domain, admin email and plan. So the
 * configuration below is queued into an array that goes nowhere, and
 * `crispPush()` fetches the client on the first command that did not come
 * from this file. That command is a "Contact us" press, which is the opt-in:
 * deliberate, and about the one thing the data is for.
 *
 * The cost is the bubble. A merchant now clicks Contact us and the chat opens
 * a moment later, rather than finding it already waiting.
 */

import { boot } from './runtime';

/* ------------------------------------------------------------------ *
 * Off: a pre-filled email
 * ------------------------------------------------------------------ */

const SUPPORT_ADDRESS = 'support@accessify.app';

/** Messages collected from the current burst of calls. */
let pending = [];
let scheduled = false;

/**
 * Open the merchant's mail client with whatever the caller wanted to say.
 *
 * Deferred by a tick because the call sites always fire `chat:open` first and
 * `message:send` immediately after; acting on the first would lose the message.
 */
function flush() {
  scheduled = false;

  const body = pending.join('\n\n');
  pending = [];

  const url =
    `mailto:${SUPPORT_ADDRESS}` +
    `?subject=${encodeURIComponent('Clara Accessibility Audit & AI Alt Text')}` +
    (body ? `&body=${encodeURIComponent(body)}` : '');

  window.open(url, '_blank', 'noopener');
}

function schedule() {
  if (scheduled) {
    return;
  }

  scheduled = true;
  window.setTimeout(flush, 0);
}

/**
 * Crisp's API is a command queue: `$crisp.push(["do", "chat:open"])`.
 * Only the two commands the ported components use are understood; anything
 * else is accepted and ignored, which is what a queue-shaped API should do.
 */
const mailtoQueue = {
  push(command) {
    if (!Array.isArray(command)) {
      return;
    }

    const [verb, action, args] = command;

    if (verb !== 'do') {
      return;
    }

    if (action === 'message:send' && Array.isArray(args)) {
      const [, text] = args;

      if (text) {
        pending.push(String(text));
      }

      schedule();

      return;
    }

    if (action === 'chat:open') {
      schedule();
    }
  },
};

/* ------------------------------------------------------------------ *
 * On: the real client
 * ------------------------------------------------------------------ */

const support = boot.support || {};
const enabled = !!support.chatEnabled && !!support.crispWebsiteId;

/**
 * True while bootCrisp() is queueing its own configuration.
 *
 * Those pushes only fill an array in this page. What makes them leave the
 * browser is the vendor script, and that is now held back until a merchant
 * asks for support — so the flag exists to tell the two apart.
 */
let configuring = false;

/** Queue one Crisp command, whether or not the real client has arrived yet. */
export function crispPush(command) {
  if (typeof window === 'undefined') {
    return;
  }

  window.$crisp = window.$crisp || [];
  window.$crisp.push(command);

  /*
   * The first command that is not our own configuration came from a merchant
   * pressing a support button, and that press is the consent. Everything
   * queued before it goes out with it.
   */
  if (!configuring) {
    scheduleVendorScript();
  }
}

/** Open the chat, optionally with the first message already typed. */
export function openCrispChat(message) {
  crispPush(['do', 'chat:open']);

  if (message) {
    crispPush(['do', 'message:send', ['text', message]]);
  }
}

/**
 * Inject Crisp's client once the browser has nothing better to do.
 */
function loadVendorScript() {
  if (document.querySelector('script[data-clara-audit-crisp]')) {
    return;
  }

  const script = document.createElement('script');
  script.src = 'https://client.crisp.chat/l.js';
  script.async = true;
  script.dataset.claraAuditCrisp = 'true';
  document.head.appendChild(script);
}

function scheduleVendorScript() {
  /*
   * Read off `window` rather than called through it: Safari only shipped
   * requestIdleCallback in 16.4, and the timeout keeps a busy tab from
   * postponing support chat forever.
   */
  const idle = window.requestIdleCallback;

  if (typeof idle === 'function') {
    idle(loadVendorScript, { timeout: 3000 });
  } else {
    window.setTimeout(loadVendorScript, 1500);
  }
}

/*
 * Names that can never resolve, so an address at one can never be reached.
 *
 * RFC 6761 reserves `test`, `example`, `invalid` and `localhost`; `local`
 * is mDNS and `internal` is the private-network convention.
 */
const UNROUTABLE_TLDS = ['test', 'example', 'invalid', 'localhost', 'local', 'internal'];

/**
 * Is this an address worth handing to Crisp?
 *
 * Not a validator — Crisp has its own and is welcome to it. This catches
 * only the one case that is certain and common: a development install, whose
 * `admin_email` is something like `dev@accessify.test`. Crisp refuses it, and
 * refuses it *in the chat window*, so the first thing a developer sees on
 * opening support is a pink "You mistyped your email, can you check it?"
 * about an address they never typed. Sending nothing is the better answer:
 * the nickname still names the site, and the `store_email` row still carries
 * the address for an agent to read.
 *
 * @param {string} address
 * @returns {boolean}
 */
function isRoutable(address) {
  const domain = String(address || '').split('@')[1] || '';

  if (!domain.includes('.')) {
    return false;
  }

  return !UNROUTABLE_TLDS.includes(domain.split('.').pop().toLowerCase());
}

/**
 * What a support agent sees beside the conversation.
 *
 * The same fields the Shopify app sends from `app.blade.php` and the Wix app
 * from its `use-crisp.ts`, so one shared inbox shows one shape whichever
 * product a merchant is on: who they are, where their site is, and what they
 * pay. `platform` is what tells an agent which of the three they are looking
 * at — without it they have to guess from the shape of the domain.
 */
function sendSession() {
  const pairs = [
    ['platform', 'WordPress'],
    ['store_name', support.siteName || ''],
    ['store_domain', support.siteDomain || ''],
    ['store_email', support.siteEmail || ''],
    ['plan', support.plan || ''],
  ].filter(([, value]) => value);

  crispPush(['set', 'session:data', [pairs]]);

  /*
   * Also set it as the visitor's own email, not just a row in the table.
   *
   * That is the field Crisp's header prompts for ("set email"), and filling it
   * is what turns `visitor288749` into a person the inbox can thread across
   * conversations and reply to when they close the tab mid-chat.
   */
  if (isRoutable(support.siteEmail)) {
    crispPush(['set', 'user:email', [support.siteEmail]]);
  }

  /*
   * And a name to list the conversation under.
   *
   * Without this the inbox shows `visitor291831` and an agent has to open
   * the conversation and read the table below to learn which site is asking.
   * The Shopify app leaves it unset and lives with that; there is no reason
   * to copy the gap when the name is already in the boot data.
   *
   * Note the array around each value. `['set', key, [value]]` is the
   * argument form Crisp documents, and the one measured to take: pushed as
   * a bare string the nickname does not land.
   *
   * One thing a local install will not show is the email. Crisp validates
   * the address and refuses any TLD that cannot exist, which is every
   * `.test` development site — the same session accepts
   * `probe@example.com` and rejects `dev@accessify.test`. Nothing to fix:
   * on a real domain it lands, and the nickname and the `store_email` row
   * carry the site either way.
   */
  if (support.siteName) {
    crispPush(['set', 'user:nickname', [support.siteName]]);
  }
}

function bootCrisp() {
  configuring = true;

  window.$crisp = window.$crisp || [];
  window.$crisp.push(["set", "session:segments", [["accessify", "accessify-wordpress"]]]);
  window.CRISP_WEBSITE_ID = support.crispWebsiteId;

  /*
   * Left where Crisp puts it, bottom right.
   *
   * It spent a while reversed to the bottom left, and the reason is worth
   * recording so nobody moves it back by reflex. The save bar used to be
   * fixed across the foot of the screen with its buttons at the right end,
   * and Crisp’s launcher is fixed at the bottom right with a z-index of
   * 1000002 — an order of magnitude above the bar’s. Two fixed elements
   * claiming one corner, and the higher one takes the click as well as the
   * paint, so Save was unreachable while the bubble was there.
   *
   * Reversing it moved the argument rather than ending it: on the left the
   * launcher sat over wp-admin’s menu column, and styles.css had to push it
   * clear at three breakpoints. The save bar is sticky at the top of the
   * content column now, so the bottom right is nobody else’s, and both the
   * reverse and that CSS are gone.
   *
   * If the bar ever goes back to the foot of the screen, this is the switch:
   * `['config', 'position:reverse', [true]]`, which is Crisp’s own and the
   * only reliable way — the launcher’s class is a build hash (`cc-13wro`
   * today) and its stylesheet is cross-origin, so there is nothing stable to
   * restyle. Note that `['config', 'position', 'right']`, which came over
   * with the ported components, is not it: Crisp has no such key and it never
   * did anything.
   */
  crispPush(['config', 'color:theme', 'blue']);

  /*
   * The app's own mark on the conversation, as the Shopify app does with its
   * App Store listing icon and the Wix app with its own. The URL is absolute
   * and comes from the server, because wp-admin's origin is the site's and the
   * plugin directory is only known to PHP.
   */
  if (support.avatar) {
    crispPush(['set', 'user:avatar', [support.avatar]]);
  }

  /*
   * Unlike the Wix app, every field here was in the page's boot data before a
   * line of JavaScript ran — there is no query to wait on — so the session goes
   * out with the rest of the configuration rather than from a later effect.
   */
  sendSession();

  /*
   * Nothing is fetched and nothing is sent here.
   *
   * The vendor script used to be scheduled at this point, which meant Crisp
   * loaded — and the site name, domain, admin email and plan above went to it
   * — the moment a Clara screen opened. The plugin review called that
   * phoning home without consent, and it was right: guideline 7 asks for an
   * opt-in, and simply arriving on a settings screen is not one.
   *
   * So the queue above is now just an array sitting in this page. crispPush()
   * loads the client on the first command that is not one of ours, which in
   * practice is a merchant pressing "Contact us". Until then no request leaves
   * the browser and Crisp never learns the site exists.
   */
  configuring = false;
}

/* ------------------------------------------------------------------ *
 * Install
 * ------------------------------------------------------------------ */

if (typeof window !== 'undefined') {
  if (enabled) {
    bootCrisp();
  } else if (!window.$crisp) {
    window.$crisp = mailtoQueue;
  }
}

export default { enabled };
