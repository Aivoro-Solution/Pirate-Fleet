import './polyfill';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TonConnectUIProvider } from '@tonconnect/ui-react';
import { App } from './App';
import './styles/index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TonConnectUIProvider manifestUrl="https://pirate-fleet-e16.pages.dev/tonconnect-manifest.json">
      <App />
    </TonConnectUIProvider>
  </StrictMode>
);
