import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { MenuCoordinatorProvider } from './components/FloatingMenu.tsx';
import './index.css';

// Safeguard mobile browsers against stale service workers or chunk mismatch errors
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    try {
      const key = 'jv_chunk_reload_once';
      if (!window.sessionStorage.getItem(key)) {
        window.sessionStorage.setItem(key, '1');
        window.location.reload();
      }
    } catch {
      // Ignore storage access errors in private browsing
    }
  });
}

try {
  registerSW({
    immediate: true,
    onRegisterError(err) {
      console.warn('Service worker registration skipped:', err);
    },
  });
} catch (err) {
  console.warn('Service worker unavailable in this browser context:', err);
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <ErrorBoundary>
      <MenuCoordinatorProvider>
        <App />
      </MenuCoordinatorProvider>
    </ErrorBoundary>,
  );
}
