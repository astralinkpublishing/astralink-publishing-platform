import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App';
import ErrorBoundary from './firebase/ErrorBoundary';
import { FirebaseProvider } from './firebase/FirebaseProvider';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/playfair-display';
import './styles/workspace.css';
const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');
createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <FirebaseProvider>
        <App />
      </FirebaseProvider>
    </ErrorBoundary>
  </StrictMode>,
);
