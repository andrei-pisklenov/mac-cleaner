import { setDisplayLocale } from '@mac-cleaner/core/format';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App.tsx';
import './styles.css';

// Numbers and dates in the Mac's region, as main writes them (main/locale.ts), before anything renders.
setDisplayLocale(window.macCleaner.locale);

const container = document.getElementById('root');
if (!container) {
  throw new Error('Missing #root element');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
