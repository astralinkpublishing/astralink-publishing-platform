import { doc, setDoc } from 'firebase/firestore';
import { db, WEB3FORMS_ACCESS_KEY } from '../lib/firebase';
import { reportAppError } from './errorReporting';

export interface PublicSubmissionOptions {
  /** Stable client-generated ID (reused across retries for idempotency) */
  submissionId: string;
  /** Subject line sent to the Web3Forms email relay */
  emailSubject: string;
  /** Sender display label for Web3Forms */
  fromName: string;
  /** Reply-To email if available */
  replyTo?: string;
  /** Document payload persisted to Firestore `contact_inquiries/{submissionId}` */
  firestorePayload: Record<string, unknown>;
  /** Extra fields merged into the Web3Forms payload (defaults to firestorePayload) */
  emailPayload?: Record<string, unknown>;
}

export interface PublicSubmissionResult {
  ok: boolean;
  submissionId: string;
  firestoreSaved: boolean;
  emailDelivered: boolean;
  partialWarning?: string;
  errorMessage?: string;
}

export interface PublicSubmissionDeps {
  saveToFirestore?: (id: string, payload: Record<string, unknown>) => Promise<void>;
  sendToWeb3Forms?: (body: Record<string, unknown>) => Promise<boolean>;
}

function defaultSaveToFirestore(id: string, payload: Record<string, unknown>): Promise<void> {
  return setDoc(doc(db, 'contact_inquiries', id), payload);
}

async function defaultSendToWeb3Forms(body: Record<string, unknown>): Promise<boolean> {
  const response = await fetch('https://api.web3forms.com/submit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    return false;
  }

  const parsed = (await response.json().catch(() => null)) as { success?: unknown } | null;
  return parsed?.success === true;
}

export function generateIdempotentSubmissionId(prefix: 'APP' | 'INQ' | 'AST-INQ'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
      ? Array.from(crypto.getRandomValues(new Uint8Array(4)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
          .toUpperCase()
      : Math.floor(100000 + Math.random() * 900000).toString(16).toUpperCase();
  return `${prefix}-${Date.now()}-${rand}`;
}

/**
 * Reliably submits a public application or inquiry to both Firestore and Web3Forms.
 * - Explicitly inspects BOTH outcomes.
 * - Requires at least one confirmed durable delivery (Firestore write OR Web3Forms `success === true`).
 * - Preserves `submissionId` across retries so Firestore `setDoc` overwrites idempotently without duplicates.
 */
export async function submitPublicForm(
  options: PublicSubmissionOptions,
  deps: PublicSubmissionDeps = {}
): Promise<PublicSubmissionResult> {
  const saveToFirestore = deps.saveToFirestore ?? defaultSaveToFirestore;
  const sendToWeb3Forms = deps.sendToWeb3Forms ?? defaultSendToWeb3Forms;

  const web3Body: Record<string, unknown> = {
    access_key: WEB3FORMS_ACCESS_KEY,
    subject: options.emailSubject,
    from_name: options.fromName,
    ...(options.replyTo ? { replyto: options.replyTo } : {}),
    ...(options.emailPayload ?? options.firestorePayload),
  };

  const [firestoreOutcome, emailOutcome] = await Promise.allSettled([
    saveToFirestore(options.submissionId, options.firestorePayload),
    sendToWeb3Forms(web3Body),
  ]);

  const firestoreSaved = firestoreOutcome.status === 'fulfilled';
  const emailDelivered = emailOutcome.status === 'fulfilled' && emailOutcome.value === true;

  if (!firestoreSaved && firestoreOutcome.status === 'rejected') {
    reportAppError(firestoreOutcome.reason, {
      module: 'PublicSubmission',
      action: 'firestoreWriteFailed',
      entityId: options.submissionId,
    });
  }

  if (!emailDelivered) {
    const reason =
      emailOutcome.status === 'rejected'
        ? emailOutcome.reason
        : new Error('Web3Forms rejected or returned non-success payload');
    reportAppError(reason, {
      module: 'PublicSubmission',
      action: 'emailRelayFailed',
      entityId: options.submissionId,
    });
  }

  if (!firestoreSaved && !emailDelivered) {
    return {
      ok: false,
      submissionId: options.submissionId,
      firestoreSaved: false,
      emailDelivered: false,
      errorMessage:
        'We could not confirm your submission online. Your details are still saved in the form below — please try again or message us on WhatsApp at +91 73750 70711.',
    };
  }

  const partialWarning =
    firestoreSaved && !emailDelivered
      ? 'Your submission has been securely recorded. Email notification is delayed, so our team will review it directly from the publishing desk.'
      : !firestoreSaved && emailDelivered
        ? 'Your submission has been delivered to our publishing desk via email.'
        : undefined;

  return {
    ok: true,
    submissionId: options.submissionId,
    firestoreSaved,
    emailDelivered,
    partialWarning,
  };
}
