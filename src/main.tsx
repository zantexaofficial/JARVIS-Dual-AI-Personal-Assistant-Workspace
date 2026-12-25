import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { MenuCoordinatorProvider } from './components/FloatingMenu.tsx';
import './index.css';

registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <MenuCoordinatorProvider>
      <App />
    </MenuCoordinatorProvider>
  </ErrorBoundary>,
);
