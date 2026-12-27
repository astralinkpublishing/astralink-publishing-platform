import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from './firebase';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

function parseErrorMessage(error: Error): { title: string; detail: string; upgradeUrl?: string } {
  let raw = error.message;
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string | null };
    if (parsed && typeof parsed.error === 'string') {
      raw = parsed.error;
    }
  } catch {
    // Use plain message
  }

  if (raw.includes('Quota exceeded') || raw.includes('Free daily')) {
    const upgradeUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIRESTORE_DATABASE_ID}/data?openUpgradeDialog=true`;
    return {
      title: 'Firestore daily quota reached',
      detail:
        'Your Firestore free-tier daily quota has been exceeded. Quotas reset at midnight Pacific time, or you can upgrade the database plan in Firebase Console.',
      upgradeUrl,
    };
  }

  if (raw.includes('Missing or insufficient permissions') || raw.includes('permission-denied')) {
    return {
      title: 'Access denied by Firestore security rules',
      detail:
        'Your signed-in account does not have permission for this operation, or the record failed validation. Sign in with an authorized administrator account and try again.',
    };
  }

  return {
    title: 'Workspace error',
    detail: raw || 'An unexpected error occurred while synchronizing with Firestore.',
  };
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Workspace boundary caught error:', error, info);
  }

  render() {
    if (this.state.error) {
      const info = parseErrorMessage(this.state.error);
      return (
        <main className="auth-gate">
          <section className="panel auth-card" role="alert">
            <div className="panel-head">
              <div>
                <h2>{info.title}</h2>
                <p>Astralink Admin Workspace</p>
              </div>
            </div>
            <div className="detail-body">
              <p>{info.detail}</p>
              {info.upgradeUrl && (
                <p>
                  <a className="text-link" href={info.upgradeUrl} target="_blank" rel="noreferrer">
                    Open Firestore database in Firebase Console
                  </a>
                </p>
              )}
              <div className="agreement-buttons">
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => this.setState({ error: null })}
                >
                  Retry workspace
                </button>
              </div>
            </div>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
