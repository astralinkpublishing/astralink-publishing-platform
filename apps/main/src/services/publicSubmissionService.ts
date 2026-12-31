import { doc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { reportAppError } from './errorReporting';

export interface PublicSubmissionOptions {
  /** Stable client-generated ID (reused across retries for idempotency) */
  submissionId: string;
  /** Subject line sent to the first-party enquiry email relay */
  emailSubject: string;
  /** Sender display label for the enquiry notification */
  fromName: string;
  /** Reply-To email if available */
  replyTo?: string;
  /** Document payload persisted to Firestore `contact_inquiries/{submissionId}` */
  firestorePayload: Record<string, unknown>;
  /** Extra fields merged into the enquiry payload (defaults to firestorePayload) */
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
  sendToFirstPartyApi?: (body: Record<string, unknown>) => Promise<boolean>;
  /** @deprecated Legacy alias kept for compatibility with existing tests/callers. */
  sendToWeb3Forms?: (body: Record<string, unknown>) => Promise<boolean>;
}

function defaultSaveToFirestore(id: string, payload: Record<string, unknown>): Promise<void> {
  return setDoc(doc(db, 'contact_inquiries', id), payload);
}

async function defaultSendToFirstPartyApi(body: Record<string, unknown>): Promise<boolean> {
  const rawSource = String(body.source ?? '').toLowerCase();
  const source =
    rawSource.includes('sample')
      ? 'sample_design'
      : rawSource.includes('publish') || rawSource.includes('consult') || rawSource.includes('callback')
        ? 'free_consultation'
        : 'contact_us';
  const name = String(body.name ?? body.fullName ?? body.from_name ?? 'Website Visitor').trim();
  const phone = String(body.phone ?? body.whatsapp ?? body.mobile ?? '').trim();
  const email = String(body.email ?? body.replyto ?? '').trim();
  const message = String(body.message ?? body.notes ?? body.description ?? body.subject ?? '').trim();
  if (!name || (!phone && !email)) {
    return false;
  }

  const response = await fetch('/api/v1/public/enquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      source,
      name,
      ...(phone ? { phone, whatsapp: phone } : {}),
      ...(email ? { email } : {}),
      ...(body.subject ? { subject: String(body.subject) } : {}),
      ...(body.bookTitle ? { bookTitle: String(body.bookTitle) } : {}),
      ...(body.language || body.bookLanguage
        ? { bookLanguage: String(body.bookLanguage ?? body.language) }
        : {}),
      ...(body.genre || body.bookGenre ? { bookGenre: String(body.bookGenre ?? body.genre) } : {}),
      message: message || 'Website enquiry submitted.',
    }),
  });

  if (!response.ok) {
    return false;
  }

  const parsed = (await response.json().catch(() => null)) as { received?: unknown } | null;
  return parsed?.received !== false;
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
 * Reliably submits a public application or inquiry to both Firestore and the first-party enquiries API.
 * - Explicitly inspects BOTH outcomes.
 * - Requires at least one confirmed durable delivery (Firestore write OR first-party API acceptance).
 * - Preserves `submissionId` across retries so Firestore `setDoc` overwrites idempotently without duplicates.
 */
export async function submitPublicForm(
  options: PublicSubmissionOptions,
  deps: PublicSubmissionDeps = {}
): Promise<PublicSubmissionResult> {
  const saveToFirestore = deps.saveToFirestore ?? defaultSaveToFirestore;
  const sendToRelay =
    deps.sendToFirstPartyApi ?? deps.sendToWeb3Forms ?? defaultSendToFirstPartyApi;

  const relayBody: Record<string, unknown> = {
    subject: options.emailSubject,
    from_name: options.fromName,
    ...(options.replyTo ? { replyto: options.replyTo } : {}),
    ...(options.emailPayload ?? options.firestorePayload),
  };

  const [firestoreOutcome, emailOutcome] = await Promise.allSettled([
    saveToFirestore(options.submissionId, options.firestorePayload),
    sendToRelay(relayBody),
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
        : new Error('First-party enquiries API rejected or returned non-success payload');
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
