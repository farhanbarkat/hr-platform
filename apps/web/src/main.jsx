import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { RealtimeProvider } from './context/RealtimeContext.jsx';
import './index.css';

const rootEl = document.getElementById('root');
// Prerender shells keep crawler copy outside #root; clear any leftover children
// so createRoot never attempts hydration (no mismatch warnings).
if (rootEl) rootEl.replaceChildren();

// Hide static prerender sibling once the SPA boots (crawlers that skip JS still see it).
document.querySelectorAll('[data-opsdeck-prerender="true"]').forEach((node) => {
  node.setAttribute('hidden', '');
});

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <RealtimeProvider>
          <App />
        </RealtimeProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
