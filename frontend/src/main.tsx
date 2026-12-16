import { Buffer } from 'buffer';
import { Component, ReactNode, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/index.css';

// TON libraries expect a Node-style Buffer global in the browser.
const globalScope = globalThis as typeof globalThis & { Buffer?: typeof Buffer };
if (!globalScope.Buffer) {
  globalScope.Buffer = Buffer;
}

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Pirate Fleet render error', error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-[#081926] px-6 text-center text-amber-50">
        <div className="text-4xl">⚓</div>
        <div className="font-display text-lg">Something went wrong</div>
        <p className="text-sm text-amber-100/75">
          The game hit a loading error. Please reopen it.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-1 rounded-full bg-amber-500 px-5 py-2 text-sm font-extrabold text-[#231303]"
        >
          RELOAD GAME
        </button>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
