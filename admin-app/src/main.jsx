/**
 * Entry point. Mounts the admin app into the container the PHP screen prints.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@shopify/polaris/build/esm/styles.css';
import './styles.css';

// Imported for their side effects: publishing `window.shopify` and
// `window.$crisp` before any page component runs, so the ported components that
// reach for those globals rather than a hook still find them.
import './shim/app-bridge.jsx';
import './shim/crisp.js';

import App from './App.jsx';

const container = document.getElementById('clara-audit-admin-root');

if (container) {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
