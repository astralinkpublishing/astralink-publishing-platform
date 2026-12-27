import test from 'node:test';
import assert from 'node:assert/strict';

import {
  activateAuthorProfileFromAgreement,
  applyAdminBankVerification,
  applyAdminBioUpdate,
  applyAdminFullProfileUpdate,
  applyAdminPublicVisibilityUpdate,
  applyAuthorPortalProfileUpdate,
  computeAuthorProfileProgress,
  evaluateAuthorProfileBadges,
  evaluateAuthorProfileCompletion,
  evaluatePublicProfileReadiness,
  isAuthorPayoutReady,
  isAuthorProfileUnlocked,
  maskAccountNumber,
  maskPanNumber,
  resolveBankVerificationStatus,
  toSafeAuthorDirectoryRecord,
  validateProfilePhotoFile,
} from '../src/features/authors/authorProfileModel.ts';
import {
  INDIA_STATES,
  getDistrictsForState,
  parseLegacyAddress,
} from '../../main/src/lib/indiaLocations.ts';
import type { Author } from '../src/features/authors/crmModel.ts';
import type { DemoAgreement } from '../src/features/agreements/agreementModel.ts';
import { createAuthorIdentityApiHandler } from '../server/author-identity/apiHandler.mjs';
import { createPublishingRequestService } from '../server/publishing-requests/repository.mjs';
import { computeServerCanonicalAgreementSha256 } from '../server/foundation/canonicalVerification.mjs';

function makeFakeDb(initial = {}) {
  const store = new Map();
  for (const [col, docs] of Object.entries(initial)) {
    for (const [id, data] of Object.entries(docs)) {
      store.set(`${col}/${id}`, structuredClone({ id, ...data }));
    }
  }

  const getDoc = async (path) => {
    const val = store.get(path);
    return {
      exists: Boolean(val),
      id: path.split('/').pop(),
      data: () => (val ? structuredClone(val) : undefined),
    };
  };

  const query = async (collection, options = {}) => {
    const prefix = `${collection}/`;
    const rows = [];
    for (const [key, val] of store.entries()) {
      if (!key.startsWith(prefix)) continue;
      if (key.slice(prefix.length).includes('/')) continue;
      let match = true;
      for (const [fk, fv] of Object.entries(options.filters ?? {})) {
        if (val[fk] !== fv) {
          match = false;
          break;
        }
      }
      if (match) rows.push(structuredClone(val));
    }
    if (options.sort && options.sort !== '__name__') {
      const dir = options.direction === 'desc' ? -1 : 1;
      rows.sort((a, b) => String(a[options.sort] ?? '').localeCompare(String(b[options.sort] ?? '')) * dir);
    } else {
      rows.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    }
    return typeof options.limit === 'number' ? rows.slice(0, options.limit) : rows;
  };

  const runTransaction = async (fn) => {
    const snapshot = new Map(Array.from(store.entries()).map(([k, v]) => [k, structuredClone(v)]));
    const writes = [];
    let writeStarted = false;
    const tx = {
      get: async (path) => {
        if (writeStarted) {
          throw new Error('Firestore transactions require all reads to be executed before all writes.');
        }
        const val = snapshot.get(path);
        return {
          exists: Boolean(val),
          id: path.split('/').pop(),
          data: () => (val ? structuredClone(val) : undefined),
        };
      },
      create: (path, data) => {
        writeStarted = true;
        writes.push({ path, data: structuredClone(data), merge: false });
      },
      set: (path, data, opts = {}) => {
        writeStarted = true;
        writes.push({ path, data: structuredClone(data), merge: Boolean(opts.merge) });
      },
      update: (path, data) => {
        writeStarted = true;
        writes.push({ path, data: structuredClone(data), merge: true });
      },
      delete: (path) => {
        writeStarted = true;
        writes.push({ path, remove: true });
      },
    };
    const result = await fn(tx);
    for (const w of writes) {
      if (w.remove) {
        store.delete(w.path);
      } else if (w.merge && store.has(w.path)) {
        store.set(w.path, { ...store.get(w.path), ...w.data });
      } else {
        store.set(w.path, w.data);
      }
    }
    return result;
  };

  return { store, getDoc, query, runTransaction };
}

function makeFakeAuth(tokens, projectId = 'demo-project') {
  return {
    verifyIdToken: async (token) => {
      const entry = tokens[token];
      if (!entry) throw new Error('Invalid token');
      return {
        uid: entry.uid,
        email: entry.email,
        email_verified: entry.emailVerified !== false,
        aud: projectId,
        iss: `https://securetoken.google.com/${projectId}`,
        exp: Math.floor(Date.now() / 1000) + 3600,
        ...(entry.claims ?? {}),
      };
    },
  };
}

function makeDemoAgreement(overrides = {}): DemoAgreement {
  return {
    id: 'AG-100',
    projectId: 'PRJ-100',
    authorId: 'AUTH-100',
    bookId: 'BK-100',
    authorEmail: 'meera@example.in',
    snapshot: {
      title: 'Monsoon Letters',
      plan: 'Standard',
      scope: 'Standard publishing',
      revision: 1,
      capturedAt: '2026-12-01T10:00:00.000Z',
    },
    status: 'approved_by_admin',
    invitation: null,
    events: [],
    authorDetails: {
      fullName: 'Meera Joshi',
      penName: 'M. Joshi',
      phone: '+91 98111 22334',
      address: '12 Johari Bazaar, Jaipur, Rajasthan',
    },
    ...overrides,
  };
}

test('Author profile remains locked before agreement execution and unlocks with pre-fill upon execution', () => {
  const author: Author = {
    id: 'AUTH-100',
    name: 'Meera Joshi',
    title: 'Monsoon Letters',
    status: 'Demo author',
    portalEmail: 'meera@example.in',
  };
  const draftAgreement = makeDemoAgreement({ status: 'approved_by_admin' });

  assert.equal(isAuthorProfileUnlocked(author, [draftAgreement]), true);
  const preCompletion = evaluateAuthorProfileCompletion(author, [draftAgreement]);
  assert.equal(preCompletion.unlocked, true);
  assert.equal(preCompletion.status, 'incomplete');

  const preAgreementEdit = applyAuthorPortalProfileUpdate(
    [author],
    [draftAgreement],
    author.id,
    {
      addressLine: '12 Johari Bazaar',
      state: 'Rajasthan',
      district: 'Jaipur',
      pinCode: '302003',
      panNumber: 'ABCDE1234F',
      socialLinks: { website: 'https://meerajoshi.in' },
      bio: 'Draft bio saved before agreement execution.',
    },
    '2026-12-02T10:00:00.000Z',
  );
  assert.equal(preAgreementEdit.updated.state, 'Rajasthan');
  assert.equal(preAgreementEdit.updated.district, 'Jaipur');
  assert.equal(preAgreementEdit.updated.pinCode, '302003');
  assert.equal(preAgreementEdit.updated.address, '12 Johari Bazaar, Jaipur, Rajasthan - 302003');
  assert.equal(preAgreementEdit.updated.location, 'Jaipur, Rajasthan');
  assert.equal(preAgreementEdit.updated.panNumber, 'ABCDE1234F');
  assert.equal(preAgreementEdit.updated.socialLinks?.website, 'https://meerajoshi.in/');

  const executedAgreement = makeDemoAgreement({
    status: 'signed_and_executed',
    execution: {
      authorSignerName: 'Meera Joshi',
      authorSignerEmail: 'meera@example.in',
      authorSignedAt: '2026-12-02T11:00:00.000Z',
      authorConsent: true,
      publisherSignerName: 'Astralink Publishing Desk',
      publisherApprovedAt: '2026-12-02T10:30:00.000Z',
      verificationCode: 'VRF-100',
    },
  });

  const activated = activateAuthorProfileFromAgreement(
    [author],
    executedAgreement,
    '2026-12-02T11:00:00.000Z',
  );
  assert.equal(activated.newlyUnlocked, true);
  assert.equal(activated.needsProfileCompletion, true);
  assert.equal(activated.authors.length, 1);
  assert.equal(activated.author?.profileUnlocked, true);
  assert.equal(activated.author?.penName, 'M. Joshi');
  assert.equal(activated.author?.mobileNumber, '+91 98111 22334');
  assert.equal(activated.author?.address, '12 Johari Bazaar, Jaipur, Rajasthan');

  // Second executed agreement for same author never duplicates author and never overwrites completed fields
  const withCustomBio = applyAdminBioUpdate(
    activated.authors,
    author.id,
    'Custom completed biography preserved across agreements.',
    '2026-12-03T10:00:00.000Z',
  ).authors;
  const secondAgreement = makeDemoAgreement({
    id: 'AG-101',
    status: 'signed_and_executed',
    authorDetails: {
      fullName: 'Different Name',
      penName: 'Different Pen',
      phone: '+91 90000 00000',
      address: 'Different Address',
    },
  });
  const secondActivation = activateAuthorProfileFromAgreement(
    withCustomBio,
    secondAgreement,
    '2026-12-04T10:00:00.000Z',
  );
  assert.equal(secondActivation.authors.length, 1);
  assert.equal(secondActivation.newlyUnlocked, false);
  assert.equal(secondActivation.author?.penName, 'M. Joshi');
  assert.equal(secondActivation.author?.bio, 'Custom completed biography preserved across agreements.');
  assert.deepEqual(secondActivation.author?.executedAgreementIds, ['AG-100', 'AG-101']);
});

test('Bank detail modification invalidates prior verification and requires re-verification before royalty settlement', () => {
  const executedAgreement = makeDemoAgreement({ status: 'signed_and_executed' });
  const initialAuthor: Author = {
    id: 'AUTH-100',
    name: 'Meera Joshi',
    title: 'Monsoon Letters',
    status: 'Demo author',
    portalEmail: 'meera@example.in',
    mobileNumber: '+91 98111 22334',
    address: 'Jaipur, Rajasthan',
    profileUnlocked: true,
    bio: 'Award-winning poet and novelist from Jaipur writing contemporary Indian fiction.',
    photo: 'data:image/png;base64,iVBORw0KGgo=',
    bankDetails: {
      accountHolderName: 'Meera Joshi',
      bankName: 'HDFC Bank',
      accountNumber: '50100234881122',
      ifscCode: 'HDFC0001234',
    },
    bankVerificationStatus: 'verified',
    bankVerifiedAt: '2026-12-01T10:00:00.000Z',
    bankVerifiedBy: 'Admin',
  };

  assert.equal(isAuthorPayoutReady(initialAuthor), true);
  assert.equal(maskAccountNumber(initialAuthor.bankDetails?.accountNumber), '•••• •••• 1122');

  // Author changes bank account number
  const afterBankEdit = applyAuthorPortalProfileUpdate(
    [initialAuthor],
    [executedAgreement],
    initialAuthor.id,
    {
      bankDetails: {
        accountHolderName: 'Meera Joshi',
        bankName: 'State Bank of India',
        accountNumber: '3991100224499',
        ifscCode: 'SBIN0004321',
      },
    },
    '2026-12-05T09:00:00.000Z',
  );

  assert.equal(afterBankEdit.bankVerificationInvalidated, true);
  assert.equal(resolveBankVerificationStatus(afterBankEdit.updated), 'reverification_required');
  assert.equal(isAuthorPayoutReady(afterBankEdit.updated), false);
  assert.equal(afterBankEdit.updated.bankVerifiedAt, undefined);

  // Admin re-verifies
  const reVerified = applyAdminBankVerification(
    afterBankEdit.authors,
    initialAuthor.id,
    'verify',
    'Publishing Admin',
    '2026-12-05T11:00:00.000Z',
  );
  assert.equal(resolveBankVerificationStatus(reVerified.updated), 'verified');
  assert.equal(isAuthorPayoutReady(reVerified.updated), true);

  // Directory projection strictly strips bankDetails and payoutInfo
  const safeRow = toSafeAuthorDirectoryRecord(reVerified.updated, [executedAgreement]) as Record<
    string,
    unknown
  >;
  assert.equal('bankDetails' in safeRow, false);
  assert.equal('payoutInfo' in safeRow, false);
  assert.equal('accountNumber' in safeRow, false);
  assert.equal('ifscCode' in safeRow, false);
  assert.equal('upiId' in safeRow, false);
  assert.equal(safeRow.id, 'AUTH-100');

  // Photo validation checks
  assert.equal(validateProfilePhotoFile({ type: 'image/jpeg', size: 500_000 }).ok, true);
  assert.equal(validateProfilePhotoFile({ type: 'image/svg+xml', size: 1000 }).ok, false);
  assert.equal(validateProfilePhotoFile({ type: 'image/png', size: 6 * 1024 * 1024 }).ok, false);
});

test('Server canonical profile API enforces agreement gate, cross-author isolation, bidirectional sync, bank re-verification, and directory redaction', async () => {
  const db = makeFakeDb({
    admins: {
      'uid-admin': { email: 'admin@astralink.in', role: 'admin', active: true },
    },
    crm_authors: {
      'AUTH-1': {
        name: 'Rohan Verma',
        email: 'rohan@example.in',
        portalEmail: 'rohan@example.in',
        registrationSource: 'online',
        profileUnlocked: false,
      },
      'AUTH-2': {
        name: 'Kavya Nair',
        email: 'kavya@example.in',
        portalEmail: 'kavya@example.in',
        registrationSource: 'offline',
        profileUnlocked: true,
        bankDetails: {
          accountHolderName: 'Kavya Nair',
          bankName: 'ICICI Bank',
          accountNumber: '000999888777',
          ifscCode: 'ICIC0000123',
        },
        bankVerificationStatus: 'verified',
      },
    },
    authors: {
      'AUTH-1': {
        name: 'Rohan Verma',
        portalEmail: 'rohan@example.in',
      },
    },
    approved_authors: {
      'AUTH-1': {
        name: 'Rohan Verma',
      },
    },
    author_accounts: {
      'uid-author-1': {
        firebaseUid: 'uid-author-1',
        authorId: 'AUTH-1',
        verifiedEmail: 'rohan@example.in',
        roles: ['author'],
        status: 'active',
        authorWorkspaceEligible: true,
        authorizedProjectIds: ['PRJ-1'],
      },
      'uid-author-2': {
        firebaseUid: 'uid-author-2',
        authorId: 'AUTH-2',
        verifiedEmail: 'kavya@example.in',
        roles: ['author'],
        status: 'active',
        authorWorkspaceEligible: true,
        authorizedProjectIds: ['PRJ-2'],
      },
    },
    author_uid_links: {
      'uid-author-1': {
        firebaseUid: 'uid-author-1',
        authorId: 'AUTH-1',
        status: 'active',
      },
      'uid-author-2': {
        firebaseUid: 'uid-author-2',
        authorId: 'AUTH-2',
        status: 'active',
      },
    },
    agreements: {
      'AG-1': {
        authorId: 'AUTH-1',
        projectId: 'PRJ-1',
        status: 'approved_by_admin',
        authorEmail: 'rohan@example.in',
        authorDetails: {
          fullName: 'Rohan Verma',
          penName: 'R. V. Sharma',
          phone: '+91 98290 55667',
          address: 'Bapu Nagar, Jaipur, Rajasthan',
        },
      },
    },
  });

  const auth = makeFakeAuth({
    'tok-admin': { uid: 'uid-admin', email: 'admin@astralink.in' },
    'tok-author-1': { uid: 'uid-author-1', email: 'rohan@example.in' },
    'tok-author-2': { uid: 'uid-author-2', email: 'kavya@example.in' },
  });

  const handler = createAuthorIdentityApiHandler({
    db,
    auth,
    ownerUid: 'uid-admin',
    projectId: 'demo-project',
    clock: () => new Date('2026-12-06T10:00:00.000Z'),
  });

  // 1. Before agreement execution, author can already edit profile fields and sees Aspiring Author + Bank Not Added badges
  const preAgreementPatch = await handler({
    method: 'PATCH',
    url: '/api/v1/author-portal/profile',
    headers: { authorization: 'Bearer tok-author-1' },
    body: {
      bio: 'Draft biography entered before agreement execution.',
      addressLine: 'Bapu Nagar',
      state: 'Rajasthan',
      district: 'Jaipur',
      pinCode: '302015',
      panNumber: 'ABCDE1234F',
      socialLinks: { website: 'https://rohanverma.in', instagram: 'https://instagram.com/rohanverma' },
    },
  });
  assert.equal(preAgreementPatch.status, 200);
  assert.equal(preAgreementPatch.body.author.state, 'Rajasthan');
  assert.equal(preAgreementPatch.body.author.district, 'Jaipur');
  assert.equal(preAgreementPatch.body.author.pinCode, '302015');
  assert.equal(preAgreementPatch.body.author.address, 'Bapu Nagar, Jaipur, Rajasthan - 302015');
  assert.equal(preAgreementPatch.body.author.panNumber, 'ABCDE1234F');
  assert.equal(preAgreementPatch.body.author.socialLinks.website, 'https://rohanverma.in/');
  assert.deepEqual(
    preAgreementPatch.body.author.badges.map((b: { label: string }) => b.label),
    ['Aspiring Author', 'Bank Not Added'],
  );

  // 2. Server-verified activation rejects unexecuted agreement (409)
  const prematureActivate = await handler({
    method: 'POST',
    url: '/api/v1/authors/AUTH-1/activate-profile-from-agreement',
    headers: { authorization: 'Bearer tok-admin' },
    body: { agreementId: 'AG-1' },
  });
  assert.equal(prematureActivate.status, 409);
  assert.equal(prematureActivate.body.code, 'AGREEMENT_NOT_EXECUTED');

  // 3. Mark agreement executed in Firestore and run server-verified activation
  db.store.set('agreements/AG-1', {
    ...db.store.get('agreements/AG-1'),
    status: 'signed_and_executed',
  });
  const activated = await handler({
    method: 'POST',
    url: '/api/v1/authors/AUTH-1/activate-profile-from-agreement',
    headers: { authorization: 'Bearer tok-admin' },
    body: { agreementId: 'AG-1' },
  });
  assert.equal(activated.status, 200);
  assert.equal(activated.body.newlyUnlocked, true);
  assert.equal(activated.body.author.profileUnlocked, true);
  assert.equal(activated.body.author.penName, 'R. V. Sharma');
  // Pre-filled address from author's own profile is preserved (not overwritten by agreement)
  assert.equal(activated.body.author.address, 'Bapu Nagar, Jaipur, Rajasthan - 302015');
  assert.deepEqual(
    activated.body.author.badges.map((b: { label: string }) => b.label),
    ['Contracted Author', 'Bank Not Added', 'Agreement Executed'],
  );

  // Reminder notification created in publishing_notifications
  const reminder = db.store.get('publishing_notifications/NTF-PROFILE-AUTH-1');
  assert.ok(reminder);
  assert.equal(reminder.recipientRole, 'author');
  assert.equal(reminder.targetStage, 'profile');
  assert.equal(reminder.read, false);

  // 4. Author completes profile (personal + bank + bio + photo)
  const updatedByAuthor = await handler({
    method: 'PATCH',
    url: '/api/v1/author-portal/profile',
    headers: { authorization: 'Bearer tok-author-1' },
    body: {
      name: 'Rohan Verma',
      penName: 'R. V. Sharma',
      mobileNumber: '+91 98290 55667',
      whatsappNumber: '+91 98290 55667',
      address: 'Bapu Nagar, Jaipur, Rajasthan 302015',
      bio: 'Fiction writer exploring railway towns and Himalayan folklore across northern India.',
      photo: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      bankDetails: {
        accountHolderName: 'Rohan Verma',
        bankName: 'State Bank of India',
        accountNumber: '123456789012',
        ifscCode: 'SBIN0001234',
        upiId: 'rohan@oksbi',
      },
    },
  });
  assert.equal(updatedByAuthor.status, 200);
  assert.equal(updatedByAuthor.body.author.completion.status, 'complete');
  assert.equal(updatedByAuthor.body.author.bankVerification.status, 'pending_verification');

  // Incomplete-profile reminder automatically marked read once complete
  assert.equal(db.store.get('publishing_notifications/NTF-PROFILE-AUTH-1').read, true);

  // approved_authors public projection NEVER contains bankDetails
  const publicDoc = db.store.get('approved_authors/AUTH-1');
  assert.equal(publicDoc.bio, 'Fiction writer exploring railway towns and Himalayan folklore across northern India.');
  assert.equal('bankDetails' in publicDoc, false);
  assert.equal('payoutInfo' in publicDoc, false);

  // 5. Admin verifies bank details
  const verified = await handler({
    method: 'POST',
    url: '/api/v1/authors/AUTH-1/bank-verification',
    headers: { authorization: 'Bearer tok-admin' },
    body: { decision: 'verify' },
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.author.bankVerification.status, 'verified');
  assert.equal(verified.body.author.bankVerification.payoutReady, true);

  // 6. Author edits bank details -> prior verification invalidated
  const bankChanged = await handler({
    method: 'PATCH',
    url: '/api/v1/author-portal/profile',
    headers: { authorization: 'Bearer tok-author-1' },
    body: {
      bankDetails: {
        accountHolderName: 'Rohan Verma',
        bankName: 'HDFC Bank',
        accountNumber: '987654321098',
        ifscCode: 'HDFC0000456',
      },
    },
  });
  assert.equal(bankChanged.status, 200);
  assert.equal(bankChanged.body.bankVerificationInvalidated, true);
  assert.equal(bankChanged.body.author.bankVerification.status, 'reverification_required');
  assert.equal(bankChanged.body.author.bankVerification.payoutReady, false);

  // 7. Admin inline bio edit syncs back to Author Portal
  const bioEdited = await handler({
    method: 'PATCH',
    url: '/api/v1/authors/AUTH-1/bio',
    headers: { authorization: 'Bearer tok-admin' },
    body: { bio: 'Edited publisher-approved biography for back cover and storefront.' },
  });
  assert.equal(bioEdited.status, 200);

  const portalReadBack = await handler({
    method: 'GET',
    url: '/api/v1/author-portal/profile',
    headers: { authorization: 'Bearer tok-author-1' },
  });
  assert.equal(portalReadBack.status, 200);
  const accessRead = await handler({
    method: 'GET',
    url: '/api/v1/author-portal/profile?view=access',
    headers: { authorization: 'Bearer tok-author-1' },
  });
  assert.equal(accessRead.status, 200);
  assert.equal(accessRead.body.author.id, 'AUTH-1');
  assert.deepEqual(Object.keys(accessRead.body.author).sort(), [
    'executedAgreementIds', 'id', 'planName', 'profileUnlockedByAgreementId',
  ]);
  const anonymousAccessRead = await handler({
    method: 'GET', url: '/api/v1/author-portal/profile?view=access', headers: {},
  });
  assert.equal(anonymousAccessRead.status, 401);
  assert.equal(
    portalReadBack.body.author.bio,
    'Edited publisher-approved biography for back cover and storefront.',
  );

  // 8. Directory endpoint strictly strips ALL bank/payout fields (including offline author AUTH-2)
  const directory = await handler({
    method: 'GET',
    url: '/api/v1/authors',
    headers: { authorization: 'Bearer tok-admin' },
  });
  assert.equal(directory.status, 200);
  assert.equal(directory.body.items.length, 2);
  for (const item of directory.body.items) {
    assert.equal('bankDetails' in item, false);
    assert.equal('payoutInfo' in item, false);
    assert.equal('accountNumber' in item, false);
    assert.equal('ifscCode' in item, false);
    assert.equal('upiId' in item, false);
  }

  // 9. Cross-author isolation: Author 2 cannot access admin endpoints or Author 1's profile
  const crossAdminRead = await handler({
    method: 'GET',
    url: '/api/v1/authors/AUTH-1/profile',
    headers: { authorization: 'Bearer tok-author-2' },
  });
  assert.equal(crossAdminRead.status, 403);

  const author2OwnProfile = await handler({
    method: 'GET',
    url: '/api/v1/author-portal/profile',
    headers: { authorization: 'Bearer tok-author-2' },
  });
  assert.equal(author2OwnProfile.status, 200);
  assert.equal(author2OwnProfile.body.author.id, 'AUTH-2');
  assert.equal(author2OwnProfile.body.author.registrationSource, 'offline');
});

test('Publishing request verifyAgreementExecution transactionally unlocks canonical author profile', async () => {
  const approvedLegalText =
    'This synthetic publishing agreement sets out the canonical publishing schedule, author deliverables, royalty terms, and execution conditions for isolated regression testing.';
  const baseRequest = {
    id: 'PR-9',
    authorId: 'AUTH-9',
    authorName: 'Asha Kulkarni',
    authorEmail: 'asha@example.in',
    authorPhone: '+91 97777 66666',
    bookTitle: 'Silent Peaks',
    stage: 'awaiting_signature',
    agreementExecuted: false,
    agreedTotalPaise: 2499900,
    revision: 2,
    approvedRevision: 2,
    approvedLegalText,
    signingWindowExpiresAt: '2026-12-20T12:00:00.000Z',
    agreementTerms: {
      planName: 'Standard',
      deliverables: ['ISBN'],
      authorCopiesIncluded: 10,
      royaltyPrintPct: 100,
      royaltyEbookPct: 100,
    },
    selectedPlanSnapshot: {
      planId: 'standard',
      planName: 'Standard',
      version: '1',
      basePricePaise: 2499900,
      currency: 'INR',
      includedServices: ['Interior formatting'],
      deliverables: ['ISBN'],
      includedAuthorCopies: 10,
      royaltyTerms: '100% net profit',
      publishingTimeline: '60 days',
    },
  };
  const approvedCanonicalSha256 = computeServerCanonicalAgreementSha256(baseRequest, {
    approvedRevision: 2,
  });

  const db = makeFakeDb({
    crm_authors: {
      'AUTH-9': {
        name: 'Asha Kulkarni',
        email: 'asha@example.in',
        portalEmail: 'asha@example.in',
        profileUnlocked: false,
      },
    },
    publishing_requests: {
      'PR-9': {
        ...baseRequest,
        approvedCanonicalSha256,
        approvalDigest: 'a'.repeat(64),
      },
    },
  });

  const repo = createPublishingRequestService({
    db,
    signatureVerifier: {
      configured: true,
      verifyExecution: async (input) => ({
        verified: true,
        verificationSource: 'trusted_server',
        verifiedSignatureStatus: 'authoritative_verified',
        verifiedAt: '2026-12-06T12:00:00.000Z',
        executedAgreementRef: input.executedAgreementRef,
        canonicalAgreementSha256: input.expectedCanonicalSha256,
        serverVerificationId: 'SRV-VRF-9',
      }),
    },
    clock: () => '2026-12-06T12:00:00.000Z',
  });

  const adminActor = {
    uid: 'uid-admin',
    email: 'admin@astralink.in',
    emailVerified: true,
    role: 'admin',
    tokenExpiresAtMs: Date.now() + 3600_000,
  };

  await repo.verifyAgreementExecution(adminActor, 'PR-9', {
    expectedRevision: 2,
    executedAgreementRef: 'EXEC-AG-9',
    accountId: 'ACCT-9',
    purchaseIntentId: 'PI-9',
    authorId: 'AUTH-9',
  });

  const authorAfter = db.store.get('crm_authors/AUTH-9');
  assert.equal(authorAfter.profileUnlocked, true);
  assert.equal(authorAfter.profileUnlockedByAgreementId, 'EXEC-AG-9');
  assert.equal(authorAfter.mobileNumber, '+91 97777 66666');

  const reminder = db.store.get('publishing_notifications/NTF-PROFILE-AUTH-9');
  assert.ok(reminder);
  assert.equal(reminder.targetStage, 'profile');

  const updatedReq = db.store.get('publishing_requests/PR-9');
  assert.equal(updatedReq.agreementExecuted, true);
  assert.ok(updatedReq.executionArchiveId);
  assert.ok(db.store.get(`agreement_execution_archives/${updatedReq.executionArchiveId}`));
});

test('Author profile badges reflect pre-publish, post-publish, and bank verification lifecycle + India States & Districts dataset', () => {
  // India States + Union Territories dataset coverage
  assert.equal(INDIA_STATES.length, 36);
  assert.ok(getDistrictsForState('Rajasthan').includes('Jaipur'));
  assert.ok(getDistrictsForState('Maharashtra').includes('Mumbai Suburban'));
  assert.ok(getDistrictsForState('Delhi').includes('New Delhi'));

  const parsed = parseLegacyAddress('12 MI Road, Jaipur, Rajasthan - 302001');
  assert.equal(parsed.state, 'Rajasthan');
  assert.equal(parsed.district, 'Jaipur');
  assert.equal(parsed.pinCode, '302001');
  assert.equal(parsed.addressLine, '12 MI Road');
  assert.equal(maskPanNumber('ABCDE1234F'), '•••••1234F');

  const baseAuthor: Author = {
    id: 'AUTH-BADGE-1',
    name: 'Aarav Sen',
    title: 'First Draft',
    status: 'Demo author',
  };

  // 1. Before agreement & before bank details
  assert.deepEqual(
    evaluateAuthorProfileBadges(baseAuthor, [], 0).map((b) => b.label),
    ['Aspiring Author', 'Bank Not Added'],
  );

  // 2. Agreement executed + bank details added (pending verification)
  const contractedPending: Author = {
    ...baseAuthor,
    executedAgreementIds: ['AG-501'],
    bankDetails: {
      accountHolderName: 'Aarav Sen',
      bankName: 'SBI',
      accountNumber: '1234567890',
      ifscCode: 'SBIN0001234',
      accountType: 'Savings',
      branchName: 'MI Road',
    },
    bankVerificationStatus: 'pending_verification',
  };
  assert.deepEqual(
    evaluateAuthorProfileBadges(contractedPending, [], 0).map((b) => b.label),
    ['Contracted Author', 'Bank Pending Verification', 'Agreement Executed'],
  );

  // 3. Book published + bank verified
  const publishedVerified: Author = {
    ...contractedPending,
    bankVerificationStatus: 'verified',
    publishedBooksCount: 1,
  };
  assert.deepEqual(
    evaluateAuthorProfileBadges(publishedVerified, []).map((b) => b.label),
    ['Published Author', 'Bank Verified', 'Agreement Executed'],
  );

  // 4. Bank edited after verification -> Re-verification Needed
  const reverificationNeeded: Author = {
    ...publishedVerified,
    bankVerificationStatus: 'reverification_required',
  };
  assert.deepEqual(
    evaluateAuthorProfileBadges(reverificationNeeded, []).map((b) => b.label),
    ['Published Author', 'Re-verification Needed', 'Agreement Executed'],
  );
});

test('Client Admin full profile editor requires only name, enforces Our Authors Hard Lock, and enriches safe directory rows', () => {
  const legacyAuthor: Author = {
    id: 'AUTH-LEGACY-1',
    name: 'Devika Menon',
    title: '',
    status: 'Demo author',
  };

  // Initially incomplete and locked for Our Authors (missing photo & bio)
  const initialReadiness = evaluatePublicProfileReadiness(legacyAuthor);
  assert.equal(initialReadiness.ready, false);
  assert.ok(initialReadiness.missing.includes('Profile photograph'));
  assert.ok(initialReadiness.missing.includes('Author biography (at least 15 characters)'));
  assert.equal(computeAuthorProfileProgress(legacyAuthor), 0);

  assert.throws(
    () =>
      applyAdminPublicVisibilityUpdate(
        [legacyAuthor],
        legacyAuthor.id,
        { showOnOurAuthors: true },
        '2026-12-08T09:55:00.000Z',
      ),
    /Profile is locked from "Our Authors"/i,
  );

  // Admin manually adds all Author Portal fields (without needing a book title)
  const fullUpdate = applyAdminFullProfileUpdate(
    [legacyAuthor],
    [],
    legacyAuthor.id,
    {
      name: 'Devika Menon',
      penName: 'D. Menon',
      portalEmail: 'devika@example.in',
      mobileNumber: '+91 98450 11223',
      addressLine: '44 MG Road',
      state: 'Kerala',
      district: 'Ernakulam',
      city: 'Kochi',
      pinCode: '682016',
      panNumber: 'abcde9999z',
      bankDetails: {
        accountHolderName: 'Devika Menon',
        bankName: 'Federal Bank',
        accountNumber: '112233445566',
        ifscCode: 'fdrl0001234',
        accountType: 'Savings',
        branchName: 'MG Road Kochi',
        upiId: 'devika@okaxis',
      },
      photo: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      bio: 'Essayist and historian documenting coastal trade traditions of southern India.',
      socialLinks: {
        website: 'https://devikamenon.in',
        instagram: 'https://instagram.com/devikamenon',
      },
      category: 'Non-Fiction',
      role: 'Author & Historian',
      displayOrder: 2,
    },
    '2026-12-08T10:00:00.000Z',
  );

  assert.equal(fullUpdate.updated.title, '');
  assert.equal(fullUpdate.updated.panNumber, 'ABCDE9999Z');
  assert.equal(fullUpdate.updated.bankDetails?.ifscCode, 'FDRL0001234');
  assert.equal(fullUpdate.updated.bankDetails?.accountType, 'Savings');
  assert.equal(fullUpdate.updated.bankDetails?.branchName, 'MG Road Kochi');
  assert.equal(fullUpdate.updated.state, 'Kerala');
  assert.equal(fullUpdate.updated.district, 'Ernakulam');
  assert.equal(computeAuthorProfileProgress(fullUpdate.updated), 100);
  assert.equal(evaluatePublicProfileReadiness(fullUpdate.updated).ready, true);

  // Now Admin can enable Our Authors visibility
  const published = applyAdminPublicVisibilityUpdate(
    fullUpdate.authors,
    legacyAuthor.id,
    {
      showOnOurAuthors: true,
      category: 'Non-Fiction',
      role: 'Author & Historian',
      displayOrder: 2,
    },
    '2026-12-08T10:05:00.000Z',
  );
  assert.equal(published.updated.showOnOurAuthors, true);

  // Directory projection carries progress + status flags and still strips private banking/PAN
  const safeRow = toSafeAuthorDirectoryRecord(published.updated, [], 2) as Record<string, unknown>;
  assert.equal(safeRow.progressPercent, 100);
  assert.equal(safeRow.bankVerificationStatus, 'pending_verification');
  assert.equal(safeRow.showOnOurAuthors, true);
  assert.equal(safeRow.publishedBooksCount, 2);
  assert.equal('bankDetails' in safeRow, false);
  assert.equal('panNumber' in safeRow, false);
  assert.equal('payoutInfo' in safeRow, false);
});

test('Server Admin Author APIs support full manual editing, Our Authors Hard Lock -> catalogue_authors sync, directory progress, and live Bank Verified badge', async () => {
  const db = makeFakeDb({
    admins: {
      'uid-admin': { email: 'admin@astralink.in', role: 'admin', active: true },
    },
    crm_authors: {
      'AUTH-P1': {
        name: 'Siddharth Rao',
        email: 'siddharth@example.in',
        portalEmail: 'siddharth@example.in',
        registrationSource: 'online',
        profileUnlocked: false,
      },
    },
    authors: {
      'AUTH-P1': {
        name: 'Siddharth Rao',
        portalEmail: 'siddharth@example.in',
      },
    },
    author_accounts: {
      'uid-siddharth': {
        firebaseUid: 'uid-siddharth',
        authorId: 'AUTH-P1',
        verifiedEmail: 'siddharth@example.in',
        roles: ['author'],
        status: 'active',
        authorWorkspaceEligible: true,
        authorizedProjectIds: ['PRJ-PUB-1'],
      },
    },
    author_uid_links: {
      'uid-siddharth': {
        firebaseUid: 'uid-siddharth',
        authorId: 'AUTH-P1',
        status: 'active',
      },
    },
    projects: {
      'PRJ-PUB-1': {
        id: 'PRJ-PUB-1',
        authorId: 'AUTH-P1',
        title: 'Deccan Chronicles',
        stage: 'Published',
      },
    },
  });

  const auth = makeFakeAuth({
    'tok-admin': { uid: 'uid-admin', email: 'admin@astralink.in' },
    'tok-author': { uid: 'uid-siddharth', email: 'siddharth@example.in' },
  });

  const handler = createAuthorIdentityApiHandler({
    db,
    auth,
    ownerUid: 'uid-admin',
    projectId: 'demo-project',
    clock: () => new Date('2026-12-09T10:00:00.000Z'),
  });

  // 1. Hard Lock blocks enabling Our Authors while photo & bio are missing
  const lockedToggle = await handler({
    method: 'PATCH',
    url: '/api/v1/authors/AUTH-P1/public-visibility',
    headers: { authorization: 'Bearer tok-admin' },
    body: { showOnOurAuthors: true },
  });
  assert.equal(lockedToggle.status, 400);
  assert.equal(lockedToggle.body.code, 'PUBLIC_PROFILE_INCOMPLETE');
  assert.ok(Array.isArray(lockedToggle.body.details?.missing));
  assert.ok(lockedToggle.body.details.missing.includes('Profile photograph'));

  // 2. Admin manually fills full profile fields (only name required; adds photo, bio, address, bank, PAN, socials)
  const adminProfilePatch = await handler({
    method: 'PATCH',
    url: '/api/v1/authors/AUTH-P1/profile',
    headers: { authorization: 'Bearer tok-admin' },
    body: {
      name: 'Siddharth Rao',
      penName: 'S. Rao',
      mobileNumber: '+91 90000 12345',
      addressLine: '88 Banjara Hills',
      state: 'Telangana',
      district: 'Hyderabad',
      city: 'Hyderabad',
      pinCode: '500034',
      panNumber: 'ABCDE5678K',
      bankDetails: {
        accountHolderName: 'Siddharth Rao',
        bankName: 'Axis Bank',
        accountNumber: '918010012345678',
        ifscCode: 'UTIB0000123',
        accountType: 'Savings',
        branchName: 'Banjara Hills',
        upiId: 'siddharth@okaxis',
      },
      photo: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      bio: 'Novelist and architectural researcher focusing on Deccan heritage and urban stories.',
      socialLinks: { website: 'https://siddharthrao.in' },
      category: 'Historical Fiction',
      role: 'Author',
      displayOrder: 5,
    },
  });
  assert.equal(adminProfilePatch.status, 200);
  assert.equal(adminProfilePatch.body.author.progressPercent, 100);
  assert.equal(adminProfilePatch.body.author.publicReadiness.ready, true);
  assert.equal(adminProfilePatch.body.author.bankVerification.status, 'pending_verification');

  // 3. Admin enables Our Authors visibility -> syncs strictly safe fields to catalogue_authors
  const enablePublic = await handler({
    method: 'PATCH',
    url: '/api/v1/authors/AUTH-P1/public-visibility',
    headers: { authorization: 'Bearer tok-admin' },
    body: {
      showOnOurAuthors: true,
      category: 'Historical Fiction',
      role: 'Author',
      displayOrder: 5,
    },
  });
  assert.equal(enablePublic.status, 200);
  assert.equal(enablePublic.body.author.showOnOurAuthors, true);

  const catalogueDoc = db.store.get('catalogue_authors/AUTH-P1');
  assert.ok(catalogueDoc);
  assert.equal(catalogueDoc.status, 'published');
  assert.equal(catalogueDoc.showOnOurAuthors, true);
  assert.equal(catalogueDoc.displayName, 'S. Rao');
  assert.equal(catalogueDoc.category, 'Historical Fiction');
  assert.equal(catalogueDoc.role, 'Author');
  assert.equal(catalogueDoc.displayOrder, 5);
  assert.equal(catalogueDoc.photoUrl, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');
  assert.equal('bankDetails' in catalogueDoc, false);
  assert.equal('panNumber' in catalogueDoc, false);
  assert.equal('email' in catalogueDoc, false);
  assert.equal('mobileNumber' in catalogueDoc, false);
  assert.equal('address' in catalogueDoc, false);

  const publicDoc = db.store.get('authors_public/AUTH-P1');
  assert.ok(publicDoc);
  assert.equal(publicDoc.status, 'published');
  assert.equal(publicDoc.published, true);
  assert.equal(publicDoc.visibility, 'public');
  assert.equal(publicDoc.showOnOurAuthors, true);
  assert.equal(publicDoc.name, 'S. Rao');
  assert.equal(publicDoc.photo, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');
  assert.equal('bankDetails' in publicDoc, false);
  assert.equal('panNumber' in publicDoc, false);
  assert.equal('email' in publicDoc, false);
  assert.equal('mobileNumber' in publicDoc, false);
  assert.equal('address' in publicDoc, false);

  // 4. Admin verifies bank details -> Author Portal immediately sees Bank Verified + Published Author badges
  const verifyBank = await handler({
    method: 'POST',
    url: '/api/v1/authors/AUTH-P1/bank-verification',
    headers: { authorization: 'Bearer tok-admin' },
    body: { decision: 'verify' },
  });
  assert.equal(verifyBank.status, 200);
  assert.equal(verifyBank.body.author.bankVerification.status, 'verified');

  const portalProfile = await handler({
    method: 'GET',
    url: '/api/v1/author-portal/profile',
    headers: { authorization: 'Bearer tok-author' },
  });
  assert.equal(portalProfile.status, 200);
  assert.equal(portalProfile.body.author.bankVerification.status, 'verified');
  assert.equal(portalProfile.body.author.publishedBooksCount, 1);
  const badgeLabels = (portalProfile.body.author.badges ?? []).map(
    (b: { label: string }) => b.label,
  );
  assert.ok(badgeLabels.includes('Bank Verified'));
  assert.ok(badgeLabels.includes('Published Author'));

  // 4b. Already-live author edits bio on Author Portal -> authors_public & catalogue_authors stay synced
  const authorBioEdit = await handler({
    method: 'PATCH',
    url: '/api/v1/author-portal/profile',
    headers: { authorization: 'Bearer tok-author' },
    body: {
      bio: 'Updated author biography written directly from Author Portal for Our Authors page.',
    },
  });
  assert.equal(authorBioEdit.status, 200);
  assert.equal(
    db.store.get('authors_public/AUTH-P1').bio,
    'Updated author biography written directly from Author Portal for Our Authors page.',
  );
  assert.equal(
    db.store.get('catalogue_authors/AUTH-P1').bio,
    'Updated author biography written directly from Author Portal for Our Authors page.',
  );

  // 5. Admin Authors directory returns progressPercent, bankVerificationStatus, showOnOurAuthors, publishedBooksCount & omits bank/PAN
  const dirRes = await handler({
    method: 'GET',
    url: '/api/v1/authors',
    headers: { authorization: 'Bearer tok-admin' },
  });
  assert.equal(dirRes.status, 200);
  const dirRow = dirRes.body.items.find((a: { id: string }) => a.id === 'AUTH-P1');
  assert.ok(dirRow);
  assert.equal(dirRow.progressPercent, 100);
  assert.equal(dirRow.bankVerificationStatus, 'verified');
  assert.equal(dirRow.showOnOurAuthors, true);
  assert.equal(dirRow.publishedBooksCount, 1);
  assert.equal('bankDetails' in dirRow, false);
  assert.equal('panNumber' in dirRow, false);

  // 6. Hiding from Our Authors flips both catalogue_authors and authors_public back to draft & showOnOurAuthors=false
  const disablePublic = await handler({
    method: 'PATCH',
    url: '/api/v1/authors/AUTH-P1/public-visibility',
    headers: { authorization: 'Bearer tok-admin' },
    body: { showOnOurAuthors: false },
  });
  assert.equal(disablePublic.status, 200);
  const hiddenCatalogue = db.store.get('catalogue_authors/AUTH-P1');
  assert.equal(hiddenCatalogue.status, 'draft');
  assert.equal(hiddenCatalogue.showOnOurAuthors, false);
  const hiddenPublic = db.store.get('authors_public/AUTH-P1');
  assert.equal(hiddenPublic.status, 'draft');
  assert.equal(hiddenPublic.published, false);
  assert.equal(hiddenPublic.showOnOurAuthors, false);
  assert.equal(hiddenPublic.visibility, 'private');

  // 7. Admin can manually upsert a brand-new legacy author directly (even if not yet in crm_authors)
  const manualCreate = await handler({
    method: 'PATCH',
    url: '/api/v1/authors/AUTH-MANUAL-99/profile',
    headers: { authorization: 'Bearer tok-admin' },
    body: {
      name: 'Nandini Kulkarni',
      photo: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      bio: 'Marathi poet and translator published across western India.',
      showOnOurAuthors: true,
      category: 'Poetry',
    },
  });
  assert.equal(manualCreate.status, 200);
  assert.equal(manualCreate.body.author.showOnOurAuthors, true);
  assert.equal(db.store.get('authors_public/AUTH-MANUAL-99').showOnOurAuthors, true);
  assert.equal(db.store.get('authors_public/AUTH-MANUAL-99').name, 'Nandini Kulkarni');
});


