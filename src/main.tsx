import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installStaticApiShim } from './lib/staticApiShim';
import { initBrandFavicon } from './lib/branding';
import './i18n';
import App from './App.tsx';
import './index.css';

// Intercept /api/* calls on static hosting before initializing app services
installStaticApiShim();

// Initialize website brand tab logo / favicon
initBrandFavicon();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);