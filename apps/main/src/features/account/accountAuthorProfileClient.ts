import { composeStructuredAddress, parseLegacyAddress } from '../../lib/indiaLocations';

/** Canonical author profile. Account/billing data is intentionally not written here. */
export const AUTHOR_FIELDS = [
  'name',
  'penName',
  'portalEmail',
  'mobileNumber',
  'whatsappNumber',
  'addressLine',
  'state',
  'district',
  'city',
  'pinCode',
  'address',
  'location',
  'panNumber',
  'bio',
] as const;
export const BANK_FIELDS = [
  'accountHolderName',
  'bankName',
  'accountNumber',
  'ifscCode',
  'branchName',
  'accountType',
  'upiId',
] as const;
export const SOCIAL_FIELDS = ['website', 'instagram', 'linkedin', 'goodreads'] as const;

export type AuthorField = (typeof AUTHOR_FIELDS)[number];
export type BankField = (typeof BANK_FIELDS)[number];
export type SocialField = (typeof SOCIAL_FIELDS)[number];

export type AuthorProfileBadge = {
  id: string;
  category: string;
  label: string;
  tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' | 'copper';
};

export type AuthorDraft = Record<AuthorField, string> & {
  photo: string | null;
  bankDetails: Record<BankField, string>;
  socialLinks: Record<SocialField, string>;
};

export type AuthorProfile = {
  id: string;
  profileUnlocked: boolean;
  publishedBooksCount: number;
  badges: AuthorProfileBadge[];
  completion: {
    unlocked: boolean;
    status?: string;
    sections?: { personal?: boolean; bank?: boolean };
  };
  bankVerification: { status: string; payoutReady: boolean };
  draft: AuthorDraft;
};

export type AuthorPatch = Partial<Record<AuthorField, string>> & {
  photo?: string | null;
  bankDetails?: Record<BankField, string>;
  socialLinks?: Record<SocialField, string>;
};

const str = (value: unknown) => (typeof value === 'string' ? value : '');
const fields = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

function parseBadges(raw: unknown): AuthorProfileBadge[] {
  if (!Array.isArray(raw)) return [];
  const validTones = new Set(['neutral', 'info', 'warning', 'success', 'danger', 'copper']);
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: str(item.id) || 'badge',
      category: str(item.category) || 'general',
      label: str(item.label),
      tone: (validTones.has(str(item.tone)) ? str(item.tone) : 'neutral') as AuthorProfileBadge['tone'],
    }))
    .filter((item) => Boolean(item.label));
}

export function parseAuthorProfile(payload: unknown): AuthorProfile {
  const a = fields(fields(payload).author);
  const completion = fields(a.completion);
  const bankVerification = fields(a.bankVerification);
  const bank = fields(a.bankDetails);
  const social = fields(a.socialLinks);
  if (
    typeof a.id !== 'string' ||
    !a.id ||
    typeof a.profileUnlocked !== 'boolean' ||
    typeof completion.unlocked !== 'boolean'
  ) {
    throw Error('Author profile is unavailable.');
  }
  const sections = fields(completion.sections);
  const draft = Object.fromEntries(
    AUTHOR_FIELDS.map((key) => [key, str(a[key])]),
  ) as Record<AuthorField, string>;
  draft.portalEmail = str(a.portalEmail) || str(a.email);
  draft.mobileNumber = str(a.mobileNumber) || str(a.phone);

  if (!draft.addressLine && !draft.state && !draft.district && (draft.address || draft.location)) {
    const parsed = parseLegacyAddress(draft.address, draft.location);
    draft.addressLine = parsed.addressLine;
    draft.city = parsed.city;
    draft.district = parsed.district;
    draft.state = parsed.state;
    draft.pinCode = parsed.pinCode;
  }

  const bankDraft = Object.fromEntries(
    BANK_FIELDS.map((key) => [key, str(bank[key])]),
  ) as Record<BankField, string>;
  if (!bankDraft.accountType) {
    bankDraft.accountType = 'Savings';
  }
  const socialDraft = Object.fromEntries(
    SOCIAL_FIELDS.map((key) => [key, str(social[key])]),
  ) as Record<SocialField, string>;

  return {
    id: a.id,
    profileUnlocked: a.profileUnlocked,
    publishedBooksCount: typeof a.publishedBooksCount === 'number' ? a.publishedBooksCount : 0,
    badges: parseBadges(a.badges),
    completion: {
      unlocked: completion.unlocked,
      status: str(completion.status),
      sections: {
        personal: typeof sections.personal === 'boolean' ? sections.personal : undefined,
        bank: typeof sections.bank === 'boolean' ? sections.bank : undefined,
      },
    },
    bankVerification: {
      status: str(bankVerification.status) || 'not_provided',
      payoutReady: bankVerification.payoutReady === true,
    },
    draft: {
      ...draft,
      photo: str(a.photo) || null,
      bankDetails: bankDraft,
      socialLinks: socialDraft,
    },
  };
}

export function canEditAuthorProfile(profile: AuthorProfile) {
  return profile.profileUnlocked === true && profile.completion.unlocked === true;
}

function normalizedBank(bank: AuthorDraft['bankDetails']): AuthorDraft['bankDetails'] {
  return {
    ...bank,
    accountHolderName: bank.accountHolderName.trim(),
    bankName: bank.bankName.trim(),
    accountNumber: bank.accountNumber.trim(),
    ifscCode: bank.ifscCode.trim().toUpperCase(),
    branchName: bank.branchName.trim(),
    accountType: bank.accountType === 'Current' ? 'Current' : 'Savings',
    upiId: bank.upiId.trim(),
  };
}

function normalizedSocial(links: AuthorDraft['socialLinks']): AuthorDraft['socialLinks'] {
  return {
    website: links.website.trim(),
    instagram: links.instagram.trim(),
    linkedin: links.linkedin.trim(),
    goodreads: links.goodreads.trim(),
  };
}

export function bankChanged(
  before: AuthorDraft['bankDetails'],
  after: AuthorDraft['bankDetails'],
) {
  const a = normalizedBank(before);
  const b = normalizedBank(after);
  return BANK_FIELDS.some((key) =>
    key === 'upiId' ? a[key].toLowerCase() !== b[key].toLowerCase() : a[key] !== b[key],
  );
}

export function socialChanged(
  before: AuthorDraft['socialLinks'],
  after: AuthorDraft['socialLinks'],
) {
  const a = normalizedSocial(before);
  const b = normalizedSocial(after);
  return SOCIAL_FIELDS.some((key) => a[key] !== b[key]);
}

/** Only edited fields are sent. A biography/photo edit cannot overwrite payout details. */
export function buildAuthorPatch(before: AuthorDraft, after: AuthorDraft): AuthorPatch {
  const patch: AuthorPatch = {};
  const structuredTouched = (['addressLine', 'city', 'district', 'state', 'pinCode'] as const).some(
    (key) => before[key].trim() !== after[key].trim(),
  );

  for (const key of AUTHOR_FIELDS) {
    if (key === 'address' || key === 'location') continue;
    const prevVal = key === 'panNumber' ? before[key].trim().toUpperCase() : before[key].trim();
    const nextVal = key === 'panNumber' ? after[key].trim().toUpperCase() : after[key].trim();
    if (prevVal !== nextVal) patch[key] = nextVal;
  }

  if (structuredTouched) {
    const composed = composeStructuredAddress({
      addressLine: after.addressLine,
      city: after.city,
      district: after.district,
      state: after.state,
      pinCode: after.pinCode,
    });
    if (composed.address) patch.address = composed.address;
    if (composed.location) patch.location = composed.location;
  } else {
    if (before.address.trim() !== after.address.trim()) patch.address = after.address.trim();
    if (before.location.trim() !== after.location.trim()) patch.location = after.location.trim();
  }

  if (before.photo !== after.photo) patch.photo = after.photo;
  if (bankChanged(before.bankDetails, after.bankDetails)) {
    patch.bankDetails = normalizedBank(after.bankDetails);
  }
  if (socialChanged(before.socialLinks, after.socialLinks)) {
    patch.socialLinks = normalizedSocial(after.socialLinks);
  }
  return patch;
}

export function assertFreshProfile(
  base: AuthorProfile,
  current: AuthorProfile,
  patch: AuthorPatch,
) {
  if (base.id !== current.id || !canEditAuthorProfile(current)) {
    throw Error('Author profile access changed. Reload your profile.');
  }
  for (const key of AUTHOR_FIELDS) {
    if (patch[key] !== undefined && base.draft[key] !== current.draft[key]) {
      throw Error('Your author details changed elsewhere. Reload before saving.');
    }
  }
  if (patch.photo !== undefined && base.draft.photo !== current.draft.photo) {
    throw Error('Your photograph changed elsewhere. Reload before saving.');
  }
  if (patch.bankDetails && bankChanged(base.draft.bankDetails, current.draft.bankDetails)) {
    throw Error('Your payout details changed elsewhere. Reload before saving.');
  }
  if (patch.socialLinks && socialChanged(base.draft.socialLinks, current.draft.socialLinks)) {
    throw Error('Your author links changed elsewhere. Reload before saving.');
  }
}

export function maskPayoutAccount(value: string) {
  return value ? '•••• ' + value.slice(-4) : 'Not provided';
}

export function maskPanNumber(value: string) {
  const clean = value.trim().toUpperCase();
  return clean ? '•••••' + clean.slice(-5) : 'Not provided';
}

export function isSafeProfilePhoto(value: string | null): boolean {
  if (!value) return false;
  if (/^data:image\/(jpeg|png|webp|avif);base64,[A-Za-z0-9+/=]+$/.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

async function request(
  origin: string,
  token: string,
  method: 'GET' | 'PATCH',
  patch?: AuthorPatch,
  signal?: AbortSignal,
) {
  if (!token) throw Error('Sign in to manage your author profile.');
  const response = await fetch(origin.replace(/\/+$/, '') + '/api/v1/author-portal/profile', {
    method,
    headers: {
      Accept: 'application/json',
      Authorization: 'Bearer ' + token,
      ...(method === 'PATCH' ? { 'Content-Type': 'application/json' } : {}),
    },
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal,
    body: patch ? JSON.stringify(patch) : undefined,
  });
  if (!response.ok) {
    throw Error(
      response.status === 403
        ? 'Author profile is not unlocked for this account.'
        : response.status === 401
          ? 'Your session has expired. Sign in again.'
          : 'Unable to access your author profile. Please try again.',
    );
  }
  return (await response.json()) as unknown;
}

export async function readAccountAuthorProfile(
  origin: string,
  token: string,
  signal?: AbortSignal,
) {
  return parseAuthorProfile(await request(origin, token, 'GET', undefined, signal));
}

export async function saveAccountAuthorProfile(
  origin: string,
  token: string,
  base: AuthorProfile,
  patch: AuthorPatch,
) {
  if (!canEditAuthorProfile(base) || !Object.keys(patch).length) {
    throw Error('No authorized profile changes to save.');
  }
  const latest = await readAccountAuthorProfile(origin, token);
  assertFreshProfile(base, latest, patch);
  const payload = await request(origin, token, 'PATCH', patch);
  const profile = parseAuthorProfile(payload);
  if (profile.id !== base.id) throw Error('Profile identity changed. Reload your account.');
  return {
    profile,
    bankVerificationInvalidated: fields(payload).bankVerificationInvalidated === true,
  };
}
