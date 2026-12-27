import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import './index.css';

import { readEmailLink } from './components/auth/emailLink';

const action = readEmailLink();
const root = createRoot(document.getElementById('root')!);
if (action) {
  void import('./components/auth/EmailLinkReturn').then(({default: EmailLinkReturn}) => {
    root.render(<EmailLinkReturn action={action} />);
  });
} else root.render(
  <AuthProvider>
    <App />
  </AuthProvider>,
);
