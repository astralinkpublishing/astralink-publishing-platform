import { doc, setDoc } from 'firebase/firestore';
import { db } from './firebase';

export type ReplyMethod = 'whatsapp' | 'phone' | 'email';

export const CONTACT_TOPICS = [
  'Publishing a manuscript',
  'Plans & pricing',
  'My existing project',
  'Something else',
] as const;

export type ContactTopic = (typeof CONTACT_TOPICS)[number];

export const REPLY_METHOD_LABELS: Record<ReplyMethod, 'WhatsApp' | 'Phone call' | 'Email'> = {
  whatsapp: 'WhatsApp',
  phone: 'Phone call',
  email: 'Email',
};

export { ASTRALINK_WHATSAPP_URL, ASTRALINK_PHONE_DISPLAY, ASTRALINK_PHONE_HREF, ASTRALINK_EMAIL, ASTRALINK_EMAIL_HREF } from './contactDetails';

export interface ContactFormDraft {
  name: string;
  topic: string;
  message: string;
  replyMethod: ReplyMethod | '';
  whatsappNumber: string;
  phoneNumber: string;
  emailAddress: string;
}

export interface ContactValidationErrors {
  name?: string;
  message?: string;
  replyMethod?: string;
  contactDetail?: string;
}

export interface ContactInquiryPayload {
  inquiryId: string;
  type: 'Direct Contact Form';
  name: string;
  topic?: ContactTopic;
  message: string;
  preferredReplyMethod: 'WhatsApp' | 'Phone call' | 'Email';
  phone?: string;
  email?: string;
  status: 'New';
  timestamp: string;
}

export interface ContactSubmissionResult {
  ok: boolean;
  inquiryId: string;
  firestoreSaved: boolean;
  emailDelivered: boolean;
}

export interface ContactSubmissionDeps {
  saveToFirestore?: (inquiryId: string, payload: ContactInquiryPayload) => Promise<void>;
  sendToFirstPartyApi?: (payload: ContactInquiryPayload) => Promise<boolean>;
  /** @deprecated Legacy alias kept for compatibility with existing tests/callers. */
  sendToWeb3Forms?: (payload: ContactInquiryPayload) => Promise<boolean>;
}

/**
 * Normalizes Indian local/prefixed numbers and international phone numbers
 * while handling spaces, brackets, hyphens, dots and preventing double country codes.
 */
export function normalizePhoneNumber(rawInput: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Please enter your number.' };
  }

  // Reject letters or unexpected symbols; allow digits, leading +, spaces, hyphens, brackets, dots.
  if (!/^[+\d\s().-]+$/.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      error: 'Please enter a valid phone number using digits and an optional country code.',
    };
  }

  // Only allow a single leading '+' (or international '00' prefix).
  const plusCount = (trimmed.match(/\+/g) || []).length;
  if (plusCount > 1 || (plusCount === 1 && !trimmed.startsWith('+'))) {
    return {
      valid: false,
      normalized: '',
      error: 'Please enter a valid phone number with a single country code at the start.',
    };
  }

  const startsWithPlus = trimmed.startsWith('+');
  const digitsOnly = trimmed.replace(/\D/g, '');

  if (!digitsOnly) {
    return { valid: false, normalized: '', error: 'Please enter your number.' };
  }

  // Convert international "00" dialing prefix into "+" semantics (e.g. 0091..., 0044...)
  const hasExplicitCountryPrefix = startsWithPlus || digitsOnly.startsWith('00');
  let nationalOrIntlDigits = startsWithPlus
    ? digitsOnly
    : digitsOnly.startsWith('00')
    ? digitsOnly.slice(2)
    : digitsOnly;

  // Handle Indian numbers cleanly without double +91
  if (hasExplicitCountryPrefix) {
    // Strip accidental trunk 0 immediately after 91 (e.g. +91 09876543210)
    if (nationalOrIntlDigits.startsWith('910') && nationalOrIntlDigits.length === 13) {
      nationalOrIntlDigits = `91${nationalOrIntlDigits.slice(3)}`;
    }
    // Prevent duplicated 9191 when someone enters +91 91XXXXXXXXXX
    if (nationalOrIntlDigits.startsWith('9191') && nationalOrIntlDigits.length === 14) {
      nationalOrIntlDigits = nationalOrIntlDigits.slice(2);
    }

    if (nationalOrIntlDigits.startsWith('91')) {
      const localIndian = nationalOrIntlDigits.slice(2);
      if (localIndian.length !== 10) {
        return {
          valid: false,
          normalized: '',
          error: 'Indian numbers should have 10 digits after +91.',
        };
      }
      return {
        valid: true,
        normalized: `+91 ${localIndian.slice(0, 5)} ${localIndian.slice(5)}`,
      };
    }

    // Other international E.164 numbers: 7 to 15 digits total (country code + subscriber number)
    if (nationalOrIntlDigits.length < 7 || nationalOrIntlDigits.length > 15) {
      return {
        valid: false,
        normalized: '',
        error: 'Please enter a valid international number with country code.',
      };
    }

    return {
      valid: true,
      normalized: `+${nationalOrIntlDigits}`,
    };
  }

  // No '+' or '00': handle local Indian formats
  // Case 1: 10-digit Indian number (e.g. 98765 43210)
  if (nationalOrIntlDigits.length === 10) {
    return {
      valid: true,
      normalized: `+91 ${nationalOrIntlDigits.slice(0, 5)} ${nationalOrIntlDigits.slice(5)}`,
    };
  }

  // Case 2: 11-digit Indian number with leading trunk 0 (e.g. 09876543210)
  if (nationalOrIntlDigits.length === 11 && nationalOrIntlDigits.startsWith('0')) {
    const localIndian = nationalOrIntlDigits.slice(1);
    return {
      valid: true,
      normalized: `+91 ${localIndian.slice(0, 5)} ${localIndian.slice(5)}`,
    };
  }

  // Case 3: 12-digit Indian number entered as 91XXXXXXXXXX without '+'
  if (nationalOrIntlDigits.length === 12 && nationalOrIntlDigits.startsWith('91')) {
    const localIndian = nationalOrIntlDigits.slice(2);
    return {
      valid: true,
      normalized: `+91 ${localIndian.slice(0, 5)} ${localIndian.slice(5)}`,
    };
  }

  return {
    valid: false,
    normalized: '',
    error: 'Enter a 10-digit Indian number or include a country code (e.g. +44 or +1).',
  };
}

export function isValidEmail(rawEmail: string): boolean {
  const trimmed = rawEmail.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function validateContactForm(draft: ContactFormDraft): {
  valid: boolean;
  errors: ContactValidationErrors;
  normalizedContact: string;
} {
  const errors: ContactValidationErrors = {};
  let normalizedContact = '';

  if (!draft.name.trim()) {
    errors.name = 'Please enter your name.';
  }

  if (!draft.message.trim()) {
    errors.message = 'Please tell us what you would like to know.';
  }

  if (!draft.replyMethod) {
    errors.replyMethod = 'Please choose how you would like us to reply.';
  } else if (draft.replyMethod === 'email') {
    const email = draft.emailAddress.trim();
    if (!email) {
      errors.contactDetail = 'Please enter your email address.';
    } else if (!isValidEmail(email)) {
      errors.contactDetail = 'Please enter a valid email address.';
    } else {
      normalizedContact = email;
    }
  } else {
    const rawNumber =
      draft.replyMethod === 'whatsapp' ? draft.whatsappNumber : draft.phoneNumber;
    const phoneCheck = normalizePhoneNumber(rawNumber);
    if (!phoneCheck.valid) {
      errors.contactDetail =
        phoneCheck.error ||
        (draft.replyMethod === 'whatsapp'
          ? 'Please enter a valid WhatsApp number.'
          : 'Please enter a valid phone number.');
    } else {
      normalizedContact = phoneCheck.normalized;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalizedContact,
  };
}

export function createInquiryId(): string {
  return `INQ-${Date.now()}`;
}

export function buildContactInquiryPayload(
  draft: ContactFormDraft,
  normalizedContact: string,
  inquiryId: string,
  timestamp = new Date().toISOString()
): ContactInquiryPayload {
  if (!draft.replyMethod) {
    throw new Error('Reply method is required to build a contact inquiry payload.');
  }

  const trimmedTopic = draft.topic.trim();
  const validTopic = (CONTACT_TOPICS as readonly string[]).includes(trimmedTopic)
    ? (trimmedTopic as ContactTopic)
    : undefined;

  const payload: ContactInquiryPayload = {
    inquiryId,
    type: 'Direct Contact Form',
    name: draft.name.trim(),
    ...(validTopic ? { topic: validTopic } : {}),
    message: draft.message.trim(),
    preferredReplyMethod: REPLY_METHOD_LABELS[draft.replyMethod],
    ...(draft.replyMethod === 'email'
      ? { email: normalizedContact }
      : { phone: normalizedContact }),
    status: 'New',
    timestamp,
  };

  return payload;
}

export function getConfirmationMessage(name: string, replyMethod: ReplyMethod): string {
  const safeName = name.trim();
  switch (replyMethod) {
    case 'email':
      return `Thanks, ${safeName}. We’ve received your message and will reply by email.`;
    case 'whatsapp':
      return `Thanks, ${safeName}. We’ve received your message and will reply on WhatsApp.`;
    case 'phone':
      return `Thanks, ${safeName}. We’ve received your message and will call you back.`;
  }
}

async function defaultSaveToFirestore(
  inquiryId: string,
  payload: ContactInquiryPayload
): Promise<void> {
  await setDoc(doc(db, 'contact_inquiries', inquiryId), payload);
}

async function defaultSendToFirstPartyApi(payload: ContactInquiryPayload): Promise<boolean> {
  const response = await fetch('/api/v1/public/enquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      source: 'contact_us',
      name: payload.name,
      ...(payload.phone ? { phone: payload.phone, whatsapp: payload.phone } : {}),
      ...(payload.email ? { email: payload.email } : {}),
      ...(payload.topic ? { subject: payload.topic } : {}),
      message: payload.message,
    }),
  });

  if (!response.ok) {
    return false;
  }

  const data = (await response.json().catch(() => null)) as { received?: unknown } | null;
  return data?.received !== false;
}

/**
 * Submits an inquiry to both Firestore and the first-party enquiries API and inspects each outcome explicitly.
 * Succeeds only when Firestore confirms the save OR the first-party API confirms acceptance.
 */
export async function submitContactInquiry(
  payload: ContactInquiryPayload,
  deps: ContactSubmissionDeps = {}
): Promise<ContactSubmissionResult> {
  const saveToFirestore = deps.saveToFirestore ?? defaultSaveToFirestore;
  const sendToRelay =
    deps.sendToFirstPartyApi ?? deps.sendToWeb3Forms ?? defaultSendToFirstPartyApi;

  const [firestoreResult, relayResult] = await Promise.allSettled([
    saveToFirestore(payload.inquiryId, payload),
    sendToRelay(payload),
  ]);

  const firestoreSaved = firestoreResult.status === 'fulfilled';
  const emailDelivered = relayResult.status === 'fulfilled' && relayResult.value === true;

  return {
    ok: firestoreSaved || emailDelivered,
    inquiryId: payload.inquiryId,
    firestoreSaved,
    emailDelivered,
  };
}
