import { BackendHttpError } from '../foundation/auth.mjs';
import { appendAuditEventInTransaction } from '../foundation/transactions.mjs';

export const NOTIFICATIONS_COLLECTION = 'publishing_notifications';

const ALLOWED_PHOTO_PREFIXES = [
  'data:image/jpeg;base64,',
  'data:image/png;base64,',
  'data:image/webp;base64,',
  'data:image/avif;base64,',
];

function cleanOpt(value, max = 300) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function normField(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function hasBankDetailsProvided(bank) {
  if (!bank || typeof bank !== 'object') return false;
  const hasBank = Boolean(
    normField(bank.accountHolderName) &&
      normField(bank.bankName) &&
      normField(bank.accountNumber) &&
      normField(bank.ifscCode),
  );
  const hasUpi = Boolean(normField(bank.upiId));
  return hasBank || hasUpi;
}

export function hasAnyBankField(bank) {
  if (!bank || typeof bank !== 'object') return false;
  return Boolean(
    normField(bank.accountHolderName) ||
      normField(bank.bankName) ||
      normField(bank.accountNumber) ||
      normField(bank.ifscCode) ||
      normField(bank.branchName) ||
      normField(bank.upiId),
  );
}

export function hasBankDetailsChanged(previous, next) {
  const p = previous && typeof previous === 'object' ? previous : {};
  const n = next && typeof next === 'object' ? next : {};
  const prevType = p.accountType === 'Current' ? 'Current' : p.accountType === 'Savings' ? 'Savings' : '';
  const nextType = n.accountType === 'Current' ? 'Current' : n.accountType === 'Savings' ? 'Savings' : '';
  return (
    normField(p.accountHolderName) !== normField(n.accountHolderName) ||
    normField(p.bankName) !== normField(n.bankName) ||
    normField(p.accountNumber) !== normField(n.accountNumber) ||
    normField(p.ifscCode).toUpperCase() !== normField(n.ifscCode).toUpperCase() ||
    normField(p.branchName) !== normField(n.branchName) ||
    prevType !== nextType ||
    normField(p.upiId).toLowerCase() !== normField(n.upiId).toLowerCase()
  );
}

export function resolveServerBankVerification(doc) {
  const bank = doc?.bankDetails;
  if (!hasAnyBankField(bank)) {
    return {
      status: 'not_provided',
      verifiedAt: null,
      verifiedBy: null,
      payoutReady: false,
    };
  }
  const raw = doc?.bankVerificationStatus ?? doc?.bankVerification?.status;
  const status =
    raw === 'verified'
      ? 'verified'
      : raw === 'reverification_required'
        ? 'reverification_required'
        : 'pending_verification';
  return {
    status,
    verifiedAt: doc?.bankVerifiedAt ?? doc?.bankVerification?.verifiedAt ?? null,
    verifiedBy: doc?.bankVerifiedBy ?? doc?.bankVerification?.verifiedBy ?? null,
    payoutReady: status === 'verified' && hasBankDetailsProvided(bank),
  };
}

export function composeServerStructuredAddress(parts = {}) {
  const line = normField(parts.addressLine);
  const city = normField(parts.city);
  const district = normField(parts.district);
  const state = normField(parts.state);
  const pin = normField(parts.pinCode);

  const segments = [];
  if (line) segments.push(line);
  if (city && city.toLowerCase() !== district.toLowerCase()) segments.push(city);
  if (district) segments.push(district);
  if (state) segments.push(state);
  const joined = segments.join(', ');
  const address = pin ? (joined ? `${joined} - ${pin}` : pin) : joined;

  const locParts = [];
  if (district) locParts.push(district);
  else if (city) locParts.push(city);
  if (state) locParts.push(state);
  const location = locParts.join(', ') || address.slice(0, 120);

  return {
    address: address ? address.slice(0, 400) : null,
    location: location ? location.slice(0, 120) : null,
  };
}

export function evaluateServerProfileBadges(
  doc,
  { agreementExecuted = false, publishedBooksCount = 0 } = {},
) {
  const bankVerification = resolveServerBankVerification(doc);
  const badges = [];

  if (publishedBooksCount > 0) {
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

  if (bankVerification.status === 'verified') {
    badges.push({
      id: 'bank_verification',
      category: 'payout',
      label: 'Bank Verified',
      tone: 'success',
    });
  } else if (bankVerification.status === 'reverification_required') {
    badges.push({
      id: 'bank_verification',
      category: 'payout',
      label: 'Re-verification Needed',
      tone: 'danger',
    });
  } else if (bankVerification.status === 'pending_verification') {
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

export function evaluateServerProfileCompletion(doc, _unlockedOverride = true) {
  const unlocked = true;

  const hasAddress = Boolean(
    cleanOpt(doc?.address) ||
      cleanOpt(doc?.location) ||
      (cleanOpt(doc?.state) && cleanOpt(doc?.district)),
  );
  const personal = Boolean(
    cleanOpt(doc?.name) &&
      (cleanOpt(doc?.portalEmail) || cleanOpt(doc?.email)) &&
      (cleanOpt(doc?.mobileNumber) || cleanOpt(doc?.phone)) &&
      hasAddress,
  );
  const bank = hasBankDetailsProvided(doc?.bankDetails);
  const bio = cleanOpt(doc?.bio, 4000);
  const biography = Boolean(bio && bio.length >= 15);
  const photograph = Boolean(cleanOpt(doc?.photo, 2_000_000));

  const completedCount = [personal, bank].filter(Boolean).length;
  const missingItems = [];
  if (!personal) missingItems.push('Personal information');
  if (!bank) missingItems.push('Bank & payout details');

  const status = completedCount === 2 ? 'complete' : 'incomplete';

  return {
    unlocked,
    status,
    label: status === 'complete' ? 'Complete' : `Incomplete (${completedCount}/2)`,
    completedCount,
    totalSections: 2,
    percent: Math.round((completedCount / 2) * 100),
    sections: { personal, bank, biography, photograph },
    missingItems,
  };
}

export function computeServerProfileProgress(doc) {
  let score = 0;
  if (cleanOpt(doc?.name) && (cleanOpt(doc?.portalEmail) || cleanOpt(doc?.email))) score += 15;
  if (cleanOpt(doc?.mobileNumber) || cleanOpt(doc?.phone)) score += 15;
  const hasLine = Boolean(cleanOpt(doc?.addressLine) || cleanOpt(doc?.address));
  const hasStateDist = Boolean(
    (cleanOpt(doc?.state) && cleanOpt(doc?.district)) || cleanOpt(doc?.location),
  );
  if (hasLine) score += 10;
  if (hasStateDist) score += 10;
  if (cleanOpt(doc?.pinCode) && /^[1-9][0-9]{5}$/.test(normField(doc?.pinCode))) score += 5;
  if (hasBankDetailsProvided(doc?.bankDetails)) score += 25;
  const bio = cleanOpt(doc?.bio, 4000);
  if (bio && bio.length >= 15) score += 12;
  if (cleanOpt(doc?.photo, 2_000_000)) score += 8;
  return Math.min(100, score);
}

export function evaluateServerPublicReadiness(doc) {
  const hasName = Boolean(cleanOpt(doc?.name, 120));
  const hasPhoto = Boolean(cleanOpt(doc?.photo, 2_000_000));
  const bio = cleanOpt(doc?.bio, 4000);
  const hasBio = Boolean(bio && bio.length >= 15);
  const missing = [];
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
 * Strictly removes ALL bank, account, IFSC, UPI, PAN, and payout fields from directory projections.
 */
export function sanitizeAuthorDirectoryItem(
  doc,
  unlockedOverride = true,
  publishedBooksCount = 0,
) {
  const completion = evaluateServerProfileCompletion(doc, unlockedOverride);
  const bankVerification = resolveServerBankVerification(doc);
  const progressPercent = computeServerProfileProgress(doc);
  return {
    id: doc.id,
    name: doc.name ?? doc.fullName ?? doc.id,
    penName: doc.penName ?? null,
    photo: doc.photo ?? null,
    email: doc.email ?? doc.portalEmail ?? null,
    phone: doc.phone ?? doc.mobileNumber ?? null,
    whatsappNumber: doc.whatsappNumber ?? null,
    location: doc.location ?? null,
    category: doc.category ?? null,
    role: doc.role ?? null,
    displayOrder: typeof doc.displayOrder === 'number' ? doc.displayOrder : null,
    showOnOurAuthors: doc.showOnOurAuthors === true,
    bankVerificationStatus: bankVerification.status,
    publishedBooksCount: typeof publishedBooksCount === 'number' ? publishedBooksCount : 0,
    progressPercent,
    registrationSource: doc.registrationSource ?? 'online',
    portalLinked: Boolean(cleanOpt(doc.email ?? doc.portalEmail)),
    completion,
    updatedAt: doc.profileUpdatedAt ?? doc.updatedAt ?? null,
  };
}

/**
 * Strips all private financial/contact/tax data before updating public/storefront approved_authors.
 */
export function buildPublicApprovedAuthorPatch(doc, atIso) {
  return {
    id: doc.id,
    name: doc.name ?? doc.id,
    ...(doc.penName ? { penName: doc.penName } : {}),
    ...(doc.bio ? { bio: doc.bio } : {}),
    ...(doc.photo ? { photo: doc.photo } : {}),
    ...(doc.location ? { location: doc.location } : {}),
    ...(doc.category ? { category: doc.category } : {}),
    ...(doc.role ? { role: doc.role } : {}),
    ...(typeof doc.displayOrder === 'number' ? { displayOrder: doc.displayOrder } : {}),
    showOnOurAuthors: doc.showOnOurAuthors === true,
    ...(doc.socialLinks ? { socialLinks: doc.socialLinks } : {}),
    updatedAt: atIso,
  };
}

export function validateServerPhotoReference(photo) {
  if (photo === null || photo === undefined || photo === '') return null;
  if (typeof photo !== 'string') {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Profile photo must be a string URL or image data URI.');
  }
  const trimmed = photo.trim();
  if (trimmed.length > 2_000_000) {
    throw new BackendHttpError(400, 'PHOTO_TOO_LARGE', 'Profile photograph exceeds maximum allowed size.');
  }
  if (ALLOWED_PHOTO_PREFIXES.some((prefix) => trimmed.startsWith(prefix))) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return trimmed;
    }
  } catch {
    // Fall through to error
  }
  throw new BackendHttpError(
    400,
    'INVALID_PHOTO_FORMAT',
    'Profile photograph must be a JPG, PNG, or WebP image or a valid HTTPS URL.',
  );
}

export function sanitizePanNumberInput(rawPan) {
  if (rawPan === null || rawPan === undefined) return null;
  if (typeof rawPan !== 'string') {
    throw new BackendHttpError(400, 'INVALID_PAN', 'PAN number must be a string.');
  }
  const clean = rawPan.trim().toUpperCase();
  if (!clean) return null;
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(clean)) {
    throw new BackendHttpError(
      400,
      'INVALID_PAN',
      'PAN number must follow the standard 10-character format (e.g. ABCDE1234F).',
    );
  }
  return clean;
}

export function sanitizePinCodeInput(rawPin) {
  if (rawPin === null || rawPin === undefined) return null;
  if (typeof rawPin !== 'string') {
    throw new BackendHttpError(400, 'INVALID_PIN_CODE', 'PIN code must be a string.');
  }
  const clean = rawPin.trim();
  if (!clean) return null;
  if (!/^[1-9][0-9]{5}$/.test(clean)) {
    throw new BackendHttpError(
      400,
      'INVALID_PIN_CODE',
      'PIN code must be a valid 6-digit Indian postal code.',
    );
  }
  return clean;
}

export function sanitizeSocialLinksInput(rawLinks) {
  if (rawLinks === null || rawLinks === undefined) return null;
  if (typeof rawLinks !== 'object' || Array.isArray(rawLinks)) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'socialLinks must be an object.');
  }
  const out = {};
  for (const [key, label] of [
    ['website', 'Website'],
    ['instagram', 'Instagram URL'],
    ['linkedin', 'LinkedIn URL'],
    ['goodreads', 'Goodreads URL'],
  ]) {
    const raw = cleanOpt(rawLinks[key], 240);
    if (!raw) continue;
    const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      const parsed = new URL(candidate);
      if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname.includes('.')) {
        throw new Error('invalid');
      }
      out[key] = parsed.toString();
    } catch {
      throw new BackendHttpError(
        400,
        'INVALID_SOCIAL_URL',
        `${label} must be a valid URL (e.g. https://example.com).`,
      );
    }
  }
  return Object.keys(out).length ? out : null;
}

export function sanitizeBankDetailsInput(rawBank) {
  if (!rawBank || typeof rawBank !== 'object') return null;
  const accountHolderName = cleanOpt(rawBank.accountHolderName, 120) ?? null;
  const bankName = cleanOpt(rawBank.bankName, 120) ?? null;
  const accountNumber = cleanOpt(rawBank.accountNumber, 40) ?? null;
  const ifscCode = cleanOpt(rawBank.ifscCode, 20)?.toUpperCase() ?? null;
  const branchName = cleanOpt(rawBank.branchName, 120) ?? null;
  const accountType =
    rawBank.accountType === 'Current'
      ? 'Current'
      : rawBank.accountType === 'Savings'
        ? 'Savings'
        : null;
  const upiId = cleanOpt(rawBank.upiId, 100) ?? null;

  if (ifscCode && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscCode)) {
    throw new BackendHttpError(
      400,
      'INVALID_IFSC',
      'IFSC code must follow the standard 11-character format (e.g. SBIN0001234).',
    );
  }

  if (!accountHolderName && !bankName && !accountNumber && !ifscCode && !branchName && !upiId) {
    return null;
  }

  return {
    accountHolderName,
    bankName,
    accountNumber,
    ifscCode,
    branchName,
    accountType: accountNumber || bankName || ifscCode ? (accountType ?? 'Savings') : accountType,
    upiId,
    payoutMethod: accountNumber && upiId ? 'both' : upiId ? 'upi' : accountNumber ? 'bank' : null,
  };
}

/**
 * Transactional, idempotent server-verified activation triggered when an agreement is executed.
 * - Unlocks canonical author profile (`profileUnlocked = true`).
 * - Pre-fills ONLY missing personal info from executed agreement without overwriting completed data.
 * - Deduplicates executedAgreementIds so multiple agreements never duplicate authors.
 * - Creates a deduplicated incomplete-profile reminder notification if sections are missing.
 * - Writes an immutable audit log entry.
 */
export async function activateCanonicalAuthorProfileInTransaction(
  tx,
  {
    authorId,
    agreementId,
    agreementDetails = {},
    actor,
    atIso,
    crmCollection = 'crm_authors',
    legacyCollection = 'authors',
    auditCollection = 'author_identity_audit_logs',
  },
) {
  if (!authorId || typeof authorId !== 'string') {
    return { activated: false, newlyUnlocked: false, author: null };
  }

  const crmPath = `${crmCollection}/${authorId}`;
  const legacyPath = `${legacyCollection}/${authorId}`;
  const [crmSnap, legacySnap] = await Promise.all([tx.get(crmPath), tx.get(legacyPath)]);

  if (!crmSnap.exists && !legacySnap.exists) {
    return { activated: false, newlyUnlocked: false, author: null };
  }

  const crmData = crmSnap.exists ? crmSnap.data() : {};
  const legacyData = legacySnap.exists ? legacySnap.data() : {};
  const base = { ...legacyData, ...crmData, id: authorId };

  const wasUnlocked = base.profileUnlocked === true;
  const executedSet = new Set(Array.isArray(base.executedAgreementIds) ? base.executedAgreementIds : []);
  if (agreementId) executedSet.add(agreementId);

  const merged = {
    ...base,
    id: authorId,
    name: cleanOpt(base.name) ?? cleanOpt(agreementDetails.fullName, 120) ?? base.name ?? authorId,
    penName: cleanOpt(base.penName) ?? cleanOpt(agreementDetails.penName, 120) ?? null,
    email:
      cleanOpt(base.email ?? base.portalEmail, 160)?.toLowerCase() ??
      cleanOpt(agreementDetails.email, 160)?.toLowerCase() ??
      null,
    portalEmail:
      cleanOpt(base.portalEmail ?? base.email, 160)?.toLowerCase() ??
      cleanOpt(agreementDetails.email, 160)?.toLowerCase() ??
      null,
    phone: cleanOpt(base.phone ?? base.mobileNumber, 30) ?? cleanOpt(agreementDetails.phone, 30) ?? null,
    mobileNumber:
      cleanOpt(base.mobileNumber ?? base.phone, 30) ?? cleanOpt(agreementDetails.phone, 30) ?? null,
    whatsappNumber:
      cleanOpt(base.whatsappNumber, 30) ??
      cleanOpt(base.phone ?? base.mobileNumber, 30) ??
      cleanOpt(agreementDetails.phone, 30) ??
      null,
    address: cleanOpt(base.address, 400) ?? cleanOpt(agreementDetails.address, 400) ?? null,
    location:
      cleanOpt(base.location, 120) ??
      (cleanOpt(agreementDetails.address, 120) || null),
    profileUnlocked: true,
    profileUnlockedAt: base.profileUnlockedAt ?? atIso,
    profileUnlockedByAgreementId: base.profileUnlockedByAgreementId ?? agreementId ?? null,
    executedAgreementIds: Array.from(executedSet),
    profileUpdatedAt: atIso,
    updatedAt: atIso,
  };

  if (crmSnap.exists) {
    tx.set(crmPath, merged, { merge: true });
  }
  if (legacySnap.exists) {
    tx.set(legacyPath, merged, { merge: true });
  }

  const completion = evaluateServerProfileCompletion(merged, true);
  if (completion.status !== 'complete') {
    const reminderId = `NTF-PROFILE-${authorId}`;
    tx.set(
      `${NOTIFICATIONS_COLLECTION}/${reminderId}`,
      {
        id: reminderId,
        type: 'profile_completion_reminder',
        recipientRole: 'author',
        recipientAuthorId: authorId,
        authorId,
        projectId: agreementDetails.projectId ?? null,
        targetStage: 'profile',
        title: 'Complete your author profile',
        message: `Your publishing agreement is executed. Complete your profile (${completion.missingItems.join(', ')}) in My Profile.`,
        dedupeKey: `profile_incomplete:${authorId}`,
        read: false,
        readAt: null,
        createdAt: atIso,
        updatedAt: atIso,
      },
      { merge: true },
    );
  }

  appendAuditEventInTransaction(tx, {
    collection: auditCollection,
    entityType: 'author_profile',
    entityId: authorId,
    action: wasUnlocked
      ? 'author_profile.agreement_linked_idempotent'
      : 'author_profile.unlocked_on_agreement_execution',
    actor,
    occurredAt: atIso,
    metadata: {
      authorId,
      agreementId: agreementId ?? null,
      newlyUnlocked: !wasUnlocked,
      completionStatus: completion.status,
      completedCount: completion.completedCount,
    },
  });

  return {
    activated: true,
    newlyUnlocked: !wasUnlocked,
    author: merged,
    completion,
  };
}
