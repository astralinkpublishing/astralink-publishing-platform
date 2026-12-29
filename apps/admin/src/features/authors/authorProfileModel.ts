import type { AgreementState, DemoAgreement } from '../agreements/agreementModel';
import type { Author, AuthorBankDetails, AuthorSocialLinks, BankVerificationStatus } from './crmModel';
import { composeStructuredAddress } from '../../../../main/src/lib/indiaLocations.ts';

export type AuthorProfileCompletionStatus =
  | 'awaiting_agreement'
  | 'incomplete'
  | 'complete';

export type AuthorProfileBadgeTone = 'neutral' | 'info' | 'warning' | 'success' | 'danger' | 'copper';

export type AuthorProfileBadge = {
  id: 'publishing_status' | 'bank_verification' | 'agreement_status';
  category: 'publishing' | 'payout' | 'agreement';
  label: string;
  tone: AuthorProfileBadgeTone;
};

export type AuthorProfileSectionCompletion = {
  personal: boolean;
  bank: boolean;
  biography: boolean;
  photograph: boolean;
};

export type AuthorProfileCompletionSummary = {
  unlocked: boolean;
  status: AuthorProfileCompletionStatus;
  label: string;
  completedCount: number;
  totalSections: number;
  percent: number;
  sections: AuthorProfileSectionCompletion;
  missingItems: string[];
};

export type SafeAuthorDirectoryRecord = {
  id: string;
  name: string;
  penName?: string;
  photo?: string;
  portalEmail?: string;
  mobileNumber?: string;
  whatsappNumber?: string;
  location?: string;
  category?: string;
  role?: string;
  portalLinked: boolean;
  displayOrder?: number;
  showOnOurAuthors: boolean;
  bankVerificationStatus: BankVerificationStatus;
  publishedBooksCount: number;
  progressPercent: number;
  completion: AuthorProfileCompletionSummary;
};

export type PublicProfileReadiness = {
  ready: boolean;
  hasName: boolean;
  hasPhoto: boolean;
  hasBio: boolean;
  missing: string[];
};

export type AdminAuthorProfilePatch = AuthorPortalProfilePatch & {
  title?: string;
  category?: string;
  role?: string;
  featuredBookTitle?: string;
  testimonial?: string;
  displayOrder?: number;
  showOnOurAuthors?: boolean;
  allowIncomplete?: boolean;
};

export type AuthorPortalProfilePatch = {
  name?: string;
  penName?: string;
  portalEmail?: string;
  mobileNumber?: string;
  whatsappNumber?: string;
  address?: string;
  addressLine?: string;
  city?: string;
  district?: string;
  state?: string;
  pinCode?: string;
  location?: string;
  panNumber?: string;
  socialLinks?: AuthorSocialLinks;
  bio?: string;
  photo?: string | null;
  bankDetails?: {
    accountHolderName?: string;
    bankName?: string;
    accountNumber?: string;
    ifscCode?: string;
    branchName?: string;
    accountType?: 'Savings' | 'Current';
    upiId?: string;
  };
};

export const PROFILE_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PROFILE_PHOTO_ALLOWED_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
]);

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const PIN_RE = /^[1-9][0-9]{5}$/;

function trimOpt(value: string | undefined | null, max = 300): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function normalizeBankField(value: string | undefined | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function isValidPanNumber(value: string | undefined | null): boolean {
  const clean = normalizeBankField(value).toUpperCase();
  return !clean || PAN_RE.test(clean);
}

export function isValidPinCode(value: string | undefined | null): boolean {
  const clean = normalizeBankField(value);
  return !clean || PIN_RE.test(clean);
}

export function maskPanNumber(pan: string | undefined | null): string {
  const raw = normalizeBankField(pan).toUpperCase().replace(/\s+/g, '');
  if (!raw) return 'Not provided';
  if (raw.length <= 4) return '•••••';
  return `•••••${raw.slice(-5)}`;
}

export function normalizeSocialUrl(
  value: string | undefined | null,
  fieldLabel = 'Link',
): string | undefined {
  const raw = trimOpt(value, 240);
  if (!raw) return undefined;
  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(candidate);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname.includes('.')) {
      throw new Error(`${fieldLabel} must be a valid website URL (e.g. https://example.com).`);
    }
    return parsed.toString();
  } catch {
    throw new Error(`${fieldLabel} must be a valid website URL (e.g. https://example.com).`);
  }
}

export function sanitizeAuthorSocialLinks(
  input: AuthorSocialLinks | undefined | null,
): AuthorSocialLinks | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const website = normalizeSocialUrl(input.website, 'Website');
  const instagram = normalizeSocialUrl(input.instagram, 'Instagram URL');
  const linkedin = normalizeSocialUrl(input.linkedin, 'LinkedIn URL');
  const goodreads = normalizeSocialUrl(input.goodreads, 'Goodreads URL');
  if (!website && !instagram && !linkedin && !goodreads) return undefined;
  return {
    ...(website ? { website } : {}),
    ...(instagram ? { instagram } : {}),
    ...(linkedin ? { linkedin } : {}),
    ...(goodreads ? { goodreads } : {}),
  };
}

export function isAgreementExecuted(agreement: DemoAgreement | null | undefined): boolean {
  if (!agreement) return false;
  return agreement.status === 'signed_and_executed';
}

export function getExecutedAgreementsForAuthor(
  authorId: string,
  agreements: AgreementState = [],
): DemoAgreement[] {
  return agreements.filter((ag) => ag.authorId === authorId && isAgreementExecuted(ag));
}

export function hasExecutedAgreementForAuthor(
  author: Pick<Author, 'id' | 'executedAgreementIds' | 'profileUnlockedByAgreementId'>,
  agreements: AgreementState = [],
): boolean {
  if (author.profileUnlockedByAgreementId) return true;
  if (Array.isArray(author.executedAgreementIds) && author.executedAgreementIds.length > 0) {
    return true;
  }
  return getExecutedAgreementsForAuthor(author.id, agreements).length > 0;
}

/**
 * Author profile fields are open for editing prior to agreement execution and verification
 * so authors can complete identity, structured address, and payout details up front.
 */
export function isAuthorProfileUnlocked(
  _author: Pick<Author, 'id' | 'profileUnlocked' | 'executedAgreementIds'>,
  _agreements: AgreementState = [],
): boolean {
  return true;
}

export function hasBankDetailsProvided(bank: AuthorBankDetails | undefined | null): boolean {
  if (!bank) return false;
  const hasFullBank = Boolean(
    normalizeBankField(bank.accountHolderName) &&
      normalizeBankField(bank.bankName) &&
      normalizeBankField(bank.accountNumber) &&
      normalizeBankField(bank.ifscCode),
  );
  const hasUpi = Boolean(normalizeBankField(bank.upiId));
  return hasFullBank || hasUpi;
}

export function hasAnyBankField(bank: AuthorBankDetails | undefined | null): boolean {
  if (!bank) return false;
  return Boolean(
    normalizeBankField(bank.accountHolderName) ||
      normalizeBankField(bank.bankName) ||
      normalizeBankField(bank.accountNumber) ||
      normalizeBankField(bank.ifscCode) ||
      normalizeBankField(bank.branchName) ||
      normalizeBankField(bank.upiId),
  );
}

export function hasBankDetailsChanged(
  previous: AuthorBankDetails | undefined | null,
  next: AuthorBankDetails | undefined | null,
): boolean {
  const prevNorm = {
    accountHolderName: normalizeBankField(previous?.accountHolderName),
    bankName: normalizeBankField(previous?.bankName),
    accountNumber: normalizeBankField(previous?.accountNumber),
    ifscCode: normalizeBankField(previous?.ifscCode).toUpperCase(),
    branchName: normalizeBankField(previous?.branchName),
    accountType: previous?.accountType === 'Current' ? 'Current' : previous?.accountType === 'Savings' ? 'Savings' : '',
    upiId: normalizeBankField(previous?.upiId).toLowerCase(),
  };
  const nextNorm = {
    accountHolderName: normalizeBankField(next?.accountHolderName),
    bankName: normalizeBankField(next?.bankName),
    accountNumber: normalizeBankField(next?.accountNumber),
    ifscCode: normalizeBankField(next?.ifscCode).toUpperCase(),
    branchName: normalizeBankField(next?.branchName),
    accountType: next?.accountType === 'Current' ? 'Current' : next?.accountType === 'Savings' ? 'Savings' : '',
    upiId: normalizeBankField(next?.upiId).toLowerCase(),
  };

  return (
    prevNorm.accountHolderName !== nextNorm.accountHolderName ||
    prevNorm.bankName !== nextNorm.bankName ||
    prevNorm.accountNumber !== nextNorm.accountNumber ||
    prevNorm.ifscCode !== nextNorm.ifscCode ||
    prevNorm.branchName !== nextNorm.branchName ||
    prevNorm.accountType !== nextNorm.accountType ||
    prevNorm.upiId !== nextNorm.upiId
  );
}

export function resolveBankVerificationStatus(
  author: Pick<Author, 'bankDetails' | 'bankVerificationStatus'>,
): BankVerificationStatus {
  if (!hasAnyBankField(author.bankDetails)) {
    return 'not_provided';
  }
  if (author.bankVerificationStatus === 'verified') return 'verified';
  if (author.bankVerificationStatus === 'reverification_required') {
    return 'reverification_required';
  }
  return 'pending_verification';
}

export function bankVerificationLabel(status: BankVerificationStatus): string {
  switch (status) {
    case 'verified':
      return 'Verified for payouts';
    case 'reverification_required':
      return 'Re-verification required';
    case 'pending_verification':
      return 'Pending verification';
    default:
      return 'Not added yet';
  }
}

export function isAuthorPayoutReady(
  author: Pick<Author, 'bankDetails' | 'bankVerificationStatus'>,
): boolean {
  return (
    hasBankDetailsProvided(author.bankDetails) &&
    resolveBankVerificationStatus(author) === 'verified'
  );
}

export function maskAccountNumber(accountNumber: string | undefined | null): string {
  const raw = normalizeBankField(accountNumber).replace(/\s+/g, '');
  if (!raw) return 'Not provided';
  if (raw.length <= 4) return '••••';
  return `•••• •••• ${raw.slice(-4)}`;
}

export function evaluateAuthorProfileBadges(
  author: Pick<
    Author,
    'id' | 'executedAgreementIds' | 'profileUnlockedByAgreementId' | 'bankDetails' | 'bankVerificationStatus' | 'publishedBooksCount'
  >,
  agreements: AgreementState = [],
  publishedBooksCount?: number,
): AuthorProfileBadge[] {
  const effectivePublishedCount =
    typeof publishedBooksCount === 'number'
      ? publishedBooksCount
      : typeof author.publishedBooksCount === 'number'
        ? author.publishedBooksCount
        : 0;
  const agreementExecuted = hasExecutedAgreementForAuthor(author, agreements);
  const bankStatus = resolveBankVerificationStatus(author);

  const badges: AuthorProfileBadge[] = [];

  if (effectivePublishedCount > 0) {
    badges.push({
      id: 'publishing_status',
      category: 'publishing',
      label: 'Published Author',
      tone: 'success',
    });
  } else if (agreementExecuted) {
    badges.push({
      id: 'publishing_status',
      category: 'publishing',
      label: 'Contracted Author',
      tone: 'info',
    });
  } else {
    badges.push({
      id: 'publishing_status',
      category: 'publishing',
      label: 'Aspiring Author',
      tone: 'copper',
    });
  }

  if (bankStatus === 'verified') {
    badges.push({
      id: 'bank_verification',
      category: 'payout',
      label: 'Bank Verified',
      tone: 'success',
    });
  } else if (bankStatus === 'reverification_required') {
    badges.push({
      id: 'bank_verification',
      category: 'payout',
      label: 'Re-verification Needed',
      tone: 'danger',
    });
  } else if (bankStatus === 'pending_verification') {
    badges.push({
      id: 'bank_verification',
      category: 'payout',
      label: 'Bank Pending Verification',
      tone: 'warning',
    });
  } else {
    badges.push({
      id: 'bank_verification',
      category: 'payout',
      label: 'Bank Not Added',
      tone: 'neutral',
    });
  }

  if (agreementExecuted) {
    badges.push({
      id: 'agreement_status',
      category: 'agreement',
      label: 'Agreement Executed',
      tone: 'info',
    });
  }

  return badges;
}

export function evaluateAuthorProfileCompletion(
  author: Author,
  agreements: AgreementState = [],
): AuthorProfileCompletionSummary {
  const unlocked = isAuthorProfileUnlocked(author, agreements);

  const hasAddress = Boolean(
    trimOpt(author.address) ||
      trimOpt(author.location) ||
      (trimOpt(author.state) && trimOpt(author.district)),
  );
  const personal = Boolean(
    trimOpt(author.name) &&
      trimOpt(author.portalEmail) &&
      trimOpt(author.mobileNumber) &&
      hasAddress,
  );
  const bank = hasBankDetailsProvided(author.bankDetails);
  const biography = Boolean(trimOpt(author.bio, 4000) && trimOpt(author.bio, 4000)!.length >= 15);
  const photograph = Boolean(trimOpt(author.photo, 2_000_000));

  const sections: AuthorProfileSectionCompletion = {
    personal,
    bank,
    biography,
    photograph,
  };

  const completedCount = [personal, bank].filter(Boolean).length;
  const totalSections = 2;
  const percent = Math.round((completedCount / totalSections) * 100);

  const missingItems: string[] = [];
  if (!personal) missingItems.push('Personal information');
  if (!bank) missingItems.push('Bank & payout details');

  if (completedCount === totalSections) {
    return {
      unlocked,
      status: 'complete',
      label: 'Complete',
      completedCount,
      totalSections,
      percent: 100,
      sections,
      missingItems: [],
    };
  }

  return {
    unlocked,
    status: 'incomplete',
    label: `Incomplete (${completedCount}/2)`,
    completedCount,
    totalSections,
    percent,
    sections,
    missingItems,
  };
}

export function computeAuthorProfileProgress(
  author: Pick<
    Author,
    'name' | 'portalEmail' | 'mobileNumber' | 'address' | 'addressLine' | 'state' | 'district' | 'pinCode' | 'location' | 'bankDetails' | 'bio' | 'photo'
  >,
): number {
  let score = 0;
  if (trimOpt(author.name) && trimOpt(author.portalEmail)) score += 15;
  if (trimOpt(author.mobileNumber)) score += 15;
  const hasLine = Boolean(trimOpt(author.addressLine) || trimOpt(author.address));
  const hasStateDist = Boolean(
    (trimOpt(author.state) && trimOpt(author.district)) || trimOpt(author.location),
  );
  if (hasLine) score += 10;
  if (hasStateDist) score += 10;
  if (trimOpt(author.pinCode) && isValidPinCode(author.pinCode)) score += 5;
  if (hasBankDetailsProvided(author.bankDetails)) score += 25;
  if (trimOpt(author.bio, 4000) && trimOpt(author.bio, 4000)!.length >= 15) score += 12;
  if (trimOpt(author.photo, 2_000_000)) score += 8;
  return Math.min(100, score);
}

/**
 * Hard-lock readiness gate for publishing an author profile to the public Main website ("Our Authors").
 * Requires Full Name, Profile Photograph, and Author Biography (15+ characters).
 */
export function evaluatePublicProfileReadiness(
  author: Pick<Author, 'name' | 'photo' | 'bio'>,
): PublicProfileReadiness {
  const hasName = Boolean(trimOpt(author.name, 120));
  const hasPhoto = Boolean(trimOpt(author.photo, 2_000_000));
  const hasBio = Boolean(trimOpt(author.bio, 4000) && trimOpt(author.bio, 4000)!.length >= 15);
  const missing: string[] = [];
  if (!hasName) missing.push('Full name');
  if (!hasPhoto) missing.push('Profile photograph');
  if (!hasBio) missing.push('Author biography (at least 15 characters)');
  return {
    ready: hasName && hasPhoto && hasBio,
    hasName,
    hasPhoto,
    hasBio,
    missing,
  };
}

/**
 * Strictly non-sensitive directory projection.
 * Explicitly omits bankDetails, payoutInfo, PAN, verification secrets, and full residential address.
 */
export function toSafeAuthorDirectoryRecord(
  author: Author,
  agreements: AgreementState = [],
  publishedBooksCount?: number,
): SafeAuthorDirectoryRecord {
  const completion = evaluateAuthorProfileCompletion(author, agreements);
  const bankVerificationStatus = resolveBankVerificationStatus(author);
  const progressPercent = computeAuthorProfileProgress(author);
  return {
    id: author.id,
    name: author.name,
    ...(author.penName ? { penName: author.penName } : {}),
    ...(author.photo ? { photo: author.photo } : {}),
    ...(author.portalEmail ? { portalEmail: author.portalEmail } : {}),
    ...(author.mobileNumber ? { mobileNumber: author.mobileNumber } : {}),
    ...(author.whatsappNumber ? { whatsappNumber: author.whatsappNumber } : {}),
    ...(author.location ? { location: author.location } : {}),
    ...(author.category ? { category: author.category } : {}),
    ...(author.role ? { role: author.role } : {}),
    portalLinked: Boolean(author.portalEmail?.trim()),
    ...(typeof author.displayOrder === 'number' ? { displayOrder: author.displayOrder } : {}),
    showOnOurAuthors: Boolean(author.showOnOurAuthors),
    bankVerificationStatus,
    publishedBooksCount:
      typeof publishedBooksCount === 'number'
        ? publishedBooksCount
        : typeof author.publishedBooksCount === 'number'
          ? author.publishedBooksCount
          : 0,
    progressPercent,
    completion,
  };
}

/**
 * Automatic, idempotent canonical profile activation triggered on verified agreement execution.
 * - Unlocks the post-agreement profile workflow.
 * - Pre-fills ONLY missing fields from the executed agreement without overwriting completed data.
 * - Never creates duplicate authors even across multiple executed agreements.
 */
export function activateAuthorProfileFromAgreement(
  authors: Author[],
  agreement: DemoAgreement,
  atIso: string,
): {
  authors: Author[];
  author: Author | null;
  newlyUnlocked: boolean;
  needsProfileCompletion: boolean;
} {
  if (!isAgreementExecuted(agreement)) {
    return {
      authors,
      author: authors.find((a) => a.id === agreement.authorId) ?? null,
      newlyUnlocked: false,
      needsProfileCompletion: false,
    };
  }

  const index = authors.findIndex((a) => a.id === agreement.authorId);
  if (index === -1) {
    return {
      authors,
      author: null,
      newlyUnlocked: false,
      needsProfileCompletion: false,
    };
  }

  const current = authors[index];
  const wasUnlocked = Boolean(current.profileUnlocked);
  const existingAgreementIds = new Set(current.executedAgreementIds ?? []);
  existingAgreementIds.add(agreement.id);

  const details = agreement.authorDetails;
  const nextAuthor: Author = {
    ...current,
    name: trimOpt(current.name) ? current.name : trimOpt(details?.fullName, 120) ?? current.name,
    penName: trimOpt(current.penName) ?? trimOpt(details?.penName, 120),
    portalEmail:
      trimOpt(current.portalEmail) ??
      trimOpt(agreement.authorEmail, 160) ??
      trimOpt(agreement.execution?.authorSignerEmail, 160),
    mobileNumber: trimOpt(current.mobileNumber) ?? trimOpt(details?.phone, 30),
    whatsappNumber:
      trimOpt(current.whatsappNumber) ??
      trimOpt(current.mobileNumber) ??
      trimOpt(details?.phone, 30),
    address: trimOpt(current.address) ?? trimOpt(details?.address, 400),
    location: trimOpt(current.location) ?? trimOpt(details?.address, 120),
    profileUnlocked: true,
    profileUnlockedAt: current.profileUnlockedAt ?? atIso,
    profileUnlockedByAgreementId: current.profileUnlockedByAgreementId ?? agreement.id,
    executedAgreementIds: Array.from(existingAgreementIds),
    profileUpdatedAt: atIso,
  };

  const nextAuthors = authors.map((item, i) => (i === index ? nextAuthor : item));
  const completion = evaluateAuthorProfileCompletion(nextAuthor, [agreement]);

  return {
    authors: nextAuthors,
    author: nextAuthor,
    newlyUnlocked: !wasUnlocked,
    needsProfileCompletion: completion.status !== 'complete',
  };
}

export function validateProfilePhotoFile(file: {
  name?: string;
  type?: string;
  size?: number;
}): { ok: true } | { ok: false; error: string } {
  const type = (file.type ?? '').toLowerCase();
  if (!PROFILE_PHOTO_ALLOWED_TYPES.has(type)) {
    return {
      ok: false,
      error: 'Please upload a JPG, PNG, or WebP photograph.',
    };
  }
  if (typeof file.size === 'number' && file.size > PROFILE_PHOTO_MAX_BYTES) {
    return {
      ok: false,
      error: 'Profile photograph must be 5 MB or smaller.',
    };
  }
  return { ok: true };
}

export function isValidProfilePhotoUrl(photo: string | undefined | null): boolean {
  if (!photo) return true;
  const trimmed = photo.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('data:image/jpeg;base64,')) return true;
  if (trimmed.startsWith('data:image/png;base64,')) return true;
  if (trimmed.startsWith('data:image/webp;base64,')) return true;
  if (trimmed.startsWith('data:image/avif;base64,')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Author Portal unified My Profile update.
 * Allows pre-agreement / pre-verification profile editing while invalidating bank verification whenever payout details change.
 */
export function applyAuthorPortalProfileUpdate(
  authors: Author[],
  agreements: AgreementState,
  authorId: string,
  patch: AuthorPortalProfilePatch,
  atIso: string,
): {
  authors: Author[];
  updated: Author;
  bankVerificationInvalidated: boolean;
  completion: AuthorProfileCompletionSummary;
} {
  const index = authors.findIndex((a) => a.id === authorId);
  if (index === -1) {
    throw new Error('Author profile not found.');
  }

  const current = authors[index];

  const nextName =
    patch.name !== undefined ? trimOpt(patch.name, 120) : current.name;
  if (!nextName) {
    throw new Error('Full name is required.');
  }

  const nextEmail =
    patch.portalEmail !== undefined
      ? trimOpt(patch.portalEmail, 160)?.toLowerCase()
      : current.portalEmail;
  if (nextEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
    throw new Error('Please enter a valid email address.');
  }

  if (patch.photo !== undefined && patch.photo !== null && !isValidProfilePhotoUrl(patch.photo)) {
    throw new Error('Profile photograph must be a valid JPG, PNG, WebP, or HTTPS image.');
  }

  const nextPan =
    patch.panNumber !== undefined
      ? trimOpt(patch.panNumber, 16)?.toUpperCase()
      : current.panNumber;
  if (nextPan && !isValidPanNumber(nextPan)) {
    throw new Error('PAN number must follow the 10-character format (e.g. ABCDE1234F).');
  }

  const nextPinCode =
    patch.pinCode !== undefined ? trimOpt(patch.pinCode, 10) : current.pinCode;
  if (nextPinCode && !isValidPinCode(nextPinCode)) {
    throw new Error('PIN code must be a valid 6-digit Indian postal code.');
  }

  const nextSocialLinks =
    patch.socialLinks !== undefined
      ? sanitizeAuthorSocialLinks(patch.socialLinks)
      : current.socialLinks;

  let nextBank = current.bankDetails;
  let bankChanged = false;
  if (patch.bankDetails !== undefined) {
    const holder = trimOpt(patch.bankDetails.accountHolderName, 120);
    const bankName = trimOpt(patch.bankDetails.bankName, 120);
    const accountNumber = trimOpt(patch.bankDetails.accountNumber, 40);
    const ifscCode = trimOpt(patch.bankDetails.ifscCode, 20)?.toUpperCase();
    const branchName = trimOpt(patch.bankDetails.branchName, 120);
    const accountType: 'Savings' | 'Current' | undefined =
      patch.bankDetails.accountType === 'Current'
        ? 'Current'
        : patch.bankDetails.accountType === 'Savings'
          ? 'Savings'
          : current.bankDetails?.accountType;
    const upiId = trimOpt(patch.bankDetails.upiId, 100);

    if (ifscCode && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscCode)) {
      throw new Error('IFSC code should follow the 11-character format (e.g. SBIN0001234).');
    }

    const candidate: AuthorBankDetails = {
      ...current.bankDetails,
      accountHolderName: holder,
      bankName,
      accountNumber,
      ifscCode,
      branchName,
      accountType: accountNumber || bankName || ifscCode ? (accountType ?? 'Savings') : undefined,
      upiId,
      payoutMethod:
        accountNumber && upiId ? 'both' : upiId ? 'upi' : accountNumber ? 'bank' : undefined,
    };

    const hasAny = hasAnyBankField(candidate);
    nextBank = hasAny ? candidate : undefined;
    bankChanged = hasBankDetailsChanged(current.bankDetails, nextBank);
  }

  const prevVerification = resolveBankVerificationStatus(current);
  let nextVerificationStatus: BankVerificationStatus = prevVerification;
  let nextVerifiedAt = current.bankVerifiedAt;
  let nextVerifiedBy = current.bankVerifiedBy;
  let nextBankUpdatedAt = current.bankUpdatedAt;
  let bankVerificationInvalidated = false;

  if (bankChanged) {
    nextBankUpdatedAt = atIso;
    nextVerifiedAt = undefined;
    nextVerifiedBy = undefined;
    if (!hasAnyBankField(nextBank)) {
      nextVerificationStatus = 'not_provided';
      bankVerificationInvalidated = prevVerification === 'verified';
    } else if (prevVerification === 'verified') {
      nextVerificationStatus = 'reverification_required';
      bankVerificationInvalidated = true;
    } else {
      nextVerificationStatus = 'pending_verification';
    }
  }

  const nextAddressLine =
    patch.addressLine !== undefined ? trimOpt(patch.addressLine, 240) : current.addressLine;
  const nextCity = patch.city !== undefined ? trimOpt(patch.city, 80) : current.city;
  const nextDistrict = patch.district !== undefined ? trimOpt(patch.district, 80) : current.district;
  const nextState = patch.state !== undefined ? trimOpt(patch.state, 80) : current.state;

  const hasStructuredPatch =
    patch.addressLine !== undefined ||
    patch.city !== undefined ||
    patch.district !== undefined ||
    patch.state !== undefined ||
    patch.pinCode !== undefined;

  const composed = hasStructuredPatch
    ? composeStructuredAddress({
        addressLine: nextAddressLine,
        city: nextCity,
        district: nextDistrict,
        state: nextState,
        pinCode: nextPinCode,
      })
    : null;

  const nextAddress =
    composed?.address
      ? trimOpt(composed.address, 400)
      : patch.address !== undefined
        ? trimOpt(patch.address, 400)
        : current.address;
  const nextLocation =
    composed?.location
      ? trimOpt(composed.location, 120)
      : patch.location !== undefined
        ? trimOpt(patch.location, 120)
        : current.location ?? (nextAddress ? nextAddress.slice(0, 120) : undefined);

  const nextPhoto =
    patch.photo === null
      ? undefined
      : patch.photo !== undefined
        ? trimOpt(patch.photo, 2_000_000)
        : current.photo;

  const updated: Author = {
    ...current,
    name: nextName,
    penName: patch.penName !== undefined ? trimOpt(patch.penName, 120) : current.penName,
    portalEmail: nextEmail,
    mobileNumber:
      patch.mobileNumber !== undefined ? trimOpt(patch.mobileNumber, 30) : current.mobileNumber,
    whatsappNumber:
      patch.whatsappNumber !== undefined
        ? trimOpt(patch.whatsappNumber, 30)
        : current.whatsappNumber,
    address: nextAddress,
    addressLine: nextAddressLine,
    city: nextCity,
    district: nextDistrict,
    state: nextState,
    pinCode: nextPinCode,
    location: nextLocation,
    panNumber: nextPan,
    socialLinks: nextSocialLinks,
    bio: patch.bio !== undefined ? trimOpt(patch.bio, 4000) : current.bio,
    photo: nextPhoto,
    bankDetails: nextBank,
    bankVerificationStatus: nextVerificationStatus,
    bankVerifiedAt: nextVerifiedAt,
    bankVerifiedBy: nextVerifiedBy,
    bankUpdatedAt: nextBankUpdatedAt,
    profileUnlocked: true,
    profileUpdatedAt: atIso,
  };

  const completion = evaluateAuthorProfileCompletion(updated, agreements);
  if (completion.status === 'complete' && !updated.profileCompletedAt) {
    updated.profileCompletedAt = atIso;
  }

  const nextAuthors = authors.map((item, i) => (i === index ? updated : item));
  return {
    authors: nextAuthors,
    updated,
    bankVerificationInvalidated,
    completion,
  };
}

/**
 * Routine admin inline biography edit (bidirectionally synced with Author Portal).
 */
export function applyAdminBioUpdate(
  authors: Author[],
  authorId: string,
  bio: string,
  atIso: string,
): { authors: Author[]; updated: Author } {
  const index = authors.findIndex((a) => a.id === authorId);
  if (index === -1) {
    throw new Error('Author not found.');
  }
  const cleanBio = trimOpt(bio, 4000);
  const updated: Author = {
    ...authors[index],
    bio: cleanBio,
    profileUpdatedAt: atIso,
  };
  return {
    authors: authors.map((item, i) => (i === index ? updated : item)),
    updated,
  };
}

/**
 * Admin bank & payout verification control required prior to royalty settlement.
 */
export function applyAdminBankVerification(
  authors: Author[],
  authorId: string,
  decision: 'verify' | 'invalidate',
  actorName: string,
  atIso: string,
): { authors: Author[]; updated: Author } {
  const index = authors.findIndex((a) => a.id === authorId);
  if (index === -1) {
    throw new Error('Author not found.');
  }
  const current = authors[index];
  if (decision === 'verify' && !hasBankDetailsProvided(current.bankDetails)) {
    throw new Error('Author must provide complete bank account or UPI details before verification.');
  }

  const updated: Author = {
    ...current,
    bankVerificationStatus: decision === 'verify' ? 'verified' : 'reverification_required',
    bankVerifiedAt: decision === 'verify' ? atIso : undefined,
    bankVerifiedBy: decision === 'verify' ? actorName.trim() || 'Admin' : undefined,
    profileUpdatedAt: atIso,
  };

  return {
    authors: authors.map((item, i) => (i === index ? updated : item)),
    updated,
  };
}

/**
 * Full manual author profile edit for Admin staff.
 * Only Full Name is mandatory; all other fields (contact, structured address, bank, PAN, social links, bio, photo) are optional.
 */
export function applyAdminFullProfileUpdate(
  authors: Author[],
  agreements: AgreementState,
  authorId: string,
  patch: AdminAuthorProfilePatch,
  atIso: string,
): {
  authors: Author[];
  updated: Author;
  bankVerificationInvalidated: boolean;
  completion: AuthorProfileCompletionSummary;
} {
  const baseResult = applyAuthorPortalProfileUpdate(
    authors,
    agreements,
    authorId,
    patch,
    atIso,
  );
  const current = baseResult.updated;
  const nextShowOnOurAuthors =
    patch.showOnOurAuthors !== undefined
      ? Boolean(patch.showOnOurAuthors)
      : Boolean(current.showOnOurAuthors);

  const candidate: Author = {
    ...current,
    title: patch.title !== undefined ? trimOpt(patch.title, 160) ?? '' : current.title,
    category: patch.category !== undefined ? trimOpt(patch.category, 60) : current.category,
    role: patch.role !== undefined ? trimOpt(patch.role, 100) : current.role,
    featuredBookTitle:
      patch.featuredBookTitle !== undefined
        ? trimOpt(patch.featuredBookTitle, 160)
        : current.featuredBookTitle,
    testimonial:
      patch.testimonial !== undefined ? trimOpt(patch.testimonial, 1000) : current.testimonial,
    displayOrder:
      typeof patch.displayOrder === 'number' && Number.isFinite(patch.displayOrder)
        ? Math.max(1, Math.min(9999, Math.round(patch.displayOrder)))
        : current.displayOrder,
    showOnOurAuthors: nextShowOnOurAuthors,
  };

  if (nextShowOnOurAuthors && !patch.allowIncomplete) {
    const readiness = evaluatePublicProfileReadiness(candidate);
    if (!readiness.ready) {
      throw new Error(
        `Cannot enable "Show on Our Authors" until required public profile details are added: ${readiness.missing.join(', ')}.`,
      );
    }
  }

  return {
    ...baseResult,
    updated: candidate,
    authors: baseResult.authors.map((a) => (a.id === authorId ? candidate : a)),
  };
}

/**
 * Hard-locked public visibility toggle for Main Website "Our Authors".
 * Enforces Name + Photograph + Biography (15+ chars) before enabling public listing.
 */
export function applyAdminPublicVisibilityUpdate(
  authors: Author[],
  authorId: string,
  input: {
    showOnOurAuthors: boolean;
    allowIncomplete?: boolean;
    category?: string;
    role?: string;
    displayOrder?: number;
  },
  atIso: string,
): { authors: Author[]; updated: Author; readiness: PublicProfileReadiness } {
  const index = authors.findIndex((a) => a.id === authorId);
  if (index === -1) {
    throw new Error('Author not found.');
  }
  const current = authors[index];
  const readiness = evaluatePublicProfileReadiness(current);
  if (input.showOnOurAuthors && !readiness.ready && !input.allowIncomplete) {
    throw new Error(
      `Profile is locked from "Our Authors" until these details are added: ${readiness.missing.join(', ')}.`,
    );
  }
  const updated: Author = {
    ...current,
    showOnOurAuthors: Boolean(input.showOnOurAuthors),
    ...(input.category !== undefined ? { category: trimOpt(input.category, 60) } : {}),
    ...(input.role !== undefined ? { role: trimOpt(input.role, 100) } : {}),
    ...(typeof input.displayOrder === 'number' && Number.isFinite(input.displayOrder)
      ? { displayOrder: Math.max(1, Math.min(9999, Math.round(input.displayOrder))) }
      : {}),
    profileUpdatedAt: atIso,
  };
  return {
    authors: authors.map((item, i) => (i === index ? updated : item)),
    updated,
    readiness,
  };
}
