import test from 'node:test';
import assert from 'node:assert/strict';
import { createTransactionalFirestoreAdapter } from '../server/foundation/transactions.mjs';
import { createFirebaseAuthIdentityVerifier } from '../server/foundation/identityVerification.mjs';
import { createCrmService } from '../server/crm/repository.mjs';
import { createOfflineAuthorRegistrationService } from '../server/author-registration/repository.mjs';
import { createCrmAndRegistrationApiHandler } from '../server/crm/apiHandler.mjs';
import { createPublishingRequestService } from '../server/publishing-requests/repository.mjs';
import {
  ConnectedAuthorRegistrationAdapter,
  ConnectedCrmAdapter,
  RepositoryAdapterError,
} from '../src/backend/repositories.ts';

const PLAN_CATALOG = {
  infinity_v1: {
    planId: 'infinity_v1',
    planName: 'Infinity',
    version: '2026.1',
    active: true,
    currency: 'INR',
    basePricePaise: 1_850_000,
    includedServices: ['ISBN assignment', 'Interior formatting', 'Cover design'],
    deliverables: ['Paperback edition', 'Ebook edition', 'India & Global distribution'],
    includedAuthorCopies: 10,
    royaltyTerms: '100% net profit royalty',
    publishingTimeline: '45 days',
  },
  elite_v1: {
    planId: 'elite_v1',
    planName: 'Elite',
    version: '2026.1',
    active: true,
    currency: 'INR',
    basePricePaise: 3_450_000,
    includedServices: ['Dedicated editor', 'Custom cover', 'PR launch kit'],
    deliverables: ['Paperback + Hardcover', 'Ebook', 'Priority distribution'],
    includedAuthorCopies: 20,
    royaltyTerms: '100% net profit royalty',
    publishingTimeline: '35 days',
  },
};

function makeClock(startIso = '2026-12-07T08:00:00.000Z') {
  let ms = Date.parse(startIso);
  return () => {
    const d = new Date(ms);
    ms += 1000;
    return d;
  };
}

function makeSeqId(prefix = 'ID') {
  let n = 0;
  return () => {
    n += 1;
    return `${prefix}${String(n).padStart(4, '0')}`;
  };
}

function makeStaffActor(overrides: Record<string, unknown> = {}) {
  return {
    uid: 'staff-admin-1',
    email: 'ops@astralinkpublishing.com',
    emailVerified: true,
    role: 'admin',
    authorId: null,
    suspended: false,
    revoked: false,
    tokenExpiresAtMs: Date.now() + 3600_000,
    ...overrides,
  };
}

function makeMockAuth(tokens: Record<string, Record<string, unknown>>, users: Record<string, Record<string, unknown>> = {}) {
  return {
    async verifyIdToken(token: string) {
      const entry = tokens[token];
      if (!entry) {
        const err = new Error('Invalid token') as Error & { code?: string };
        err.code = 'auth/invalid-id-token';
        throw err;
      }
      if (entry.throwCode) {
        const err = new Error('Token rejected') as Error & { code?: string };
        err.code = String(entry.throwCode);
        throw err;
      }
      return entry;
    },
    async getUser(uid: string) {
      const u = users[uid];
      if (!u) {
        const err = new Error('User not found') as Error & { code?: string };
        err.code = 'auth/user-not-found';
        throw err;
      }
      return u;
    },
  };
}

function makeSeedDb(extraDocs: Record<string, unknown> = {}) {
  return createTransactionalFirestoreAdapter({
    'admins/staff-admin-1': {
      uid: 'staff-admin-1',
      email: 'ops@astralinkpublishing.com',
      role: 'admin',
      active: true,
      suspended: false,
      revoked: false,
    },
    'admins/editorial-1': {
      uid: 'editorial-1',
      email: 'editor@astralinkpublishing.com',
      role: 'editorial',
      active: true,
      suspended: false,
      revoked: false,
    },
    'author_accounts/author-uid-1': {
      id: 'author-uid-1',
      authorId: 'AUTH-EXISTING-1',
      firebaseUid: 'author-uid-1',
      status: 'active',
      authorWorkspaceEligible: true,
      bookstoreCustomerEligible: true,
      roles: ['author', 'customer'],
    },
    ...extraDocs,
  });
}

test('Fast Track 1B CRM: lead lifecycle, consultations, publishing request linking, search, filters, and bounded cursor pagination', async () => {
  const db = makeSeedDb();
  const clock = makeClock();
  const crm = createCrmService({ db, clock, idGenerator: makeSeqId('CRM') });
  const reqService = createPublishingRequestService({
    db,
    planCatalog: PLAN_CATALOG,
    clock,
    idGenerator: makeSeqId('REQ'),
  });
  const staff = makeStaffActor();

  const { request } = await reqService.createPublishingRequest(
    staff,
    {
      source: 'online_request',
      planId: 'infinity_v1',
      authorName: 'Aarav Sen',
      authorEmail: 'aarav@example.com',
      bookTitle: 'Monsoon Letters',
    },
    { idempotencyKey: 'req-create-1' },
  );

  // Create 3 leads
  const lead1 = (
    await crm.createLead(
      staff,
      {
        name: 'Aarav Sen',
        email: 'aarav@example.com',
        phone: '+91 9876543210',
        bookTitle: 'Monsoon Letters',
        source: 'website',
        assignedCoordinatorName: 'Meera Nair',
        followUpDate: '2026-12-01',
        internalNotes: 'Interested in Infinity package with custom cover.',
      },
      { idempotencyKey: 'lead-1' },
    )
  ).lead;

  const lead2 = (
    await crm.createLead(
      staff,
      {
        name: 'Kavya Rao',
        email: 'kavya@example.com',
        bookTitle: 'Saffron Coast',
        source: 'whatsapp',
        assignedCoordinatorName: 'Rohan Iyer',
        followUpDate: '2026-12-20',
      },
      { idempotencyKey: 'lead-2' },
    )
  ).lead;

  const lead3 = (
    await crm.createLead(
      staff,
      {
        name: 'Devika Mehta',
        email: 'devika@example.com',
        bookTitle: 'Blue Banyan',
        source: 'office',
        assignedCoordinatorName: 'Meera Nair',
        followUpDate: '2026-12-05',
      },
      { idempotencyKey: 'lead-3' },
    )
  ).lead;

  assert.equal(lead1.stage, 'new');
  assert.equal(lead1.events.length, 1);

  // Update lead assignment, stage, internal notes, activity history
  const updated = await crm.updateLead(staff, lead1.id, {
    expectedRevision: 1,
    stage: 'contacted',
    assignedCoordinatorName: 'Ananya Verma',
    followUpDate: '2026-12-04',
    internalNotes: 'Confidential pricing notes — staff only.',
    activityNote: 'Spoke on phone; manuscript ready.',
    actorName: 'Ananya Verma',
  });
  assert.equal(updated.revision, 2);
  assert.equal(updated.stage, 'contacted');
  assert.equal(updated.assignedCoordinatorName, 'Ananya Verma');
  assert.equal(updated.events.length, 2);

  // Cannot set stage directly to converted via updateLead
  await assert.rejects(
    () =>
      crm.updateLead(staff, lead1.id, {
        expectedRevision: 2,
        stage: 'converted' as never,
      }),
    (err: { status?: number; code?: string }) =>
      err.status === 400 && err.code === 'VALIDATION_ERROR',
  );

  // Add consultation — auto-advances contacted -> consultation
  const afterConsult = await crm.addLeadConsultation(staff, lead1.id, {
    expectedRevision: 2,
    channel: 'Video call',
    summary: 'Reviewed deliverables and 45-day schedule.',
    coordinator: 'Ananya Verma',
    followUpDate: '2026-12-06',
  });
  assert.equal(afterConsult.stage, 'consultation');
  assert.equal(afterConsult.consultations.length, 1);
  assert.equal(afterConsult.followUpDate, '2026-12-06');

  // Link publishing request
  const linked = await crm.linkPublishingRequest(staff, lead1.id, {
    expectedRevision: afterConsult.revision,
    publishingRequestId: request.id,
    actorName: 'Ananya Verma',
  });
  assert.equal(linked.publishingRequestId, request.id);

  // Bounded cursor pagination (limit 2 -> page 1 has 2 items + cursor, page 2 has 1 item)
  const page1 = await crm.listLeads(staff, { limit: 2 });
  assert.equal(page1.items.length, 2);
  assert.ok(page1.nextCursor);
  const page2 = await crm.listLeads(staff, { limit: 2, cursor: page1.nextCursor });
  assert.equal(page2.items.length, 1);
  assert.equal(page2.nextCursor, null);
  const allIds = new Set([...page1.items, ...page2.items].map((l) => l.id));
  assert.deepEqual(allIds, new Set([lead1.id, lead2.id, lead3.id]));

  // Search and filters
  const bySearch = await crm.listLeads(staff, { search: 'saffron' });
  assert.equal(bySearch.items.length, 1);
  assert.equal(bySearch.items[0].id, lead2.id);

  const byStage = await crm.listLeads(staff, { stage: 'consultation' });
  assert.equal(byStage.items.length, 1);
  assert.equal(byStage.items[0].id, lead1.id);

  const dueOnly = await crm.listLeads(staff, { followUpDue: true });
  assert.equal(dueOnly.items.length, 2); // lead1 (Dec 6) & lead3 (Dec 5); lead2 is Dec 20

  // Audit events written atomically
  const auditEvents = await crm.listCrmAuditEvents(staff, lead1.id);
  assert.ok(auditEvents.length >= 4);
});

test('Fast Track 1B CRM: duplicate lead detection blocks open duplicates and allows re-entry after closing', async () => {
  const db = makeSeedDb();
  const crm = createCrmService({ db, clock: makeClock(), idGenerator: makeSeqId('DUP') });
  const staff = makeStaffActor();

  const first = await crm.createLead(
    staff,
    {
      name: 'Nikhil Joshi',
      email: 'nikhil@example.com',
      bookTitle: 'Silent Peaks',
    },
    { idempotencyKey: 'dup-1' },
  );
  assert.equal(first.created, true);

  // Different idempotency key, same email + bookTitle -> 409 DUPLICATE_LEAD
  await assert.rejects(
    () =>
      crm.createLead(
        staff,
        {
          name: 'Nikhil K Joshi',
          email: 'NIKHIL@EXAMPLE.COM',
          bookTitle: '  silent   peaks ',
        },
        { idempotencyKey: 'dup-2' },
      ),
    (err: { status?: number; code?: string }) =>
      err.status === 409 && err.code === 'DUPLICATE_LEAD',
  );

  // Close the first lead -> releases active duplicate lock
  await crm.updateLead(staff, first.lead.id, {
    expectedRevision: 1,
    stage: 'closed',
    activityNote: 'Author deferred publishing.',
  });

  // Now re-opening a fresh enquiry succeeds
  const reopened = await crm.createLead(
    staff,
    {
      name: 'Nikhil Joshi',
      email: 'nikhil@example.com',
      bookTitle: 'Silent Peaks',
    },
    { idempotencyKey: 'dup-3' },
  );
  assert.equal(reopened.created, true);
  assert.notEqual(reopened.lead.id, first.lead.id);
});

test('Fast Track 1B Lead Conversion: preserves history, prevents duplicate authors, links request, enforces authorized project linking, and stays idempotent', async () => {
  const db = makeSeedDb({
    'projects/PROJ-AUTH-1': {
      id: 'PROJ-AUTH-1',
      authorId: null,
      title: 'Starlight Harbor',
    },
    'projects/PROJ-OTHER': {
      id: 'PROJ-OTHER',
      authorId: 'AUTH-SOMEONE-ELSE',
      title: 'Another Book',
    },
  });
  const clock = makeClock();
  const crm = createCrmService({ db, clock, idGenerator: makeSeqId('CONV') });
  const reqService = createPublishingRequestService({
    db,
    planCatalog: PLAN_CATALOG,
    clock,
    idGenerator: makeSeqId('PREQ'),
  });
  const staff = makeStaffActor();

  const { request } = await reqService.createPublishingRequest(
    staff,
    {
      source: 'online_request',
      planId: 'infinity_v1',
      authorName: 'Ritu Verma',
      authorEmail: 'ritu@example.com',
      bookTitle: 'Starlight Harbor',
    },
    { idempotencyKey: 'conv-req-1' },
  );

  const { lead } = await crm.createLead(
    staff,
    {
      name: 'Ritu Verma',
      email: 'ritu@example.com',
      phone: '+91 9000011111',
      bookTitle: 'Starlight Harbor',
      internalNotes: 'High priority manuscript.',
    },
    { idempotencyKey: 'conv-lead-1' },
  );

  const consulted = await crm.addLeadConsultation(staff, lead.id, {
    expectedRevision: 1,
    channel: 'Phone',
    summary: 'Confirmed print & ebook package.',
  });

  // Attempting to link a project without explicit authorizeProjectLink fails closed (403)
  await assert.rejects(
    () =>
      crm.convertLeadToAuthor(
        staff,
        lead.id,
        {
          expectedRevision: consulted.revision,
          publishingRequestId: request.id,
          projectId: 'PROJ-AUTH-1',
          authorizeProjectLink: false,
        },
        { idempotencyKey: 'conv-unauth-proj' },
      ),
    (err: { status?: number; code?: string }) =>
      err.status === 403 && err.code === 'PROJECT_LINK_UNAUTHORIZED',
  );

  // Attempting to link a nonexistent project NEVER creates one (404)
  await assert.rejects(
    () =>
      crm.convertLeadToAuthor(
        staff,
        lead.id,
        {
          expectedRevision: consulted.revision,
          projectId: 'PROJ-DOES-NOT-EXIST',
          authorizeProjectLink: true,
        },
        { idempotencyKey: 'conv-missing-proj' },
      ),
    (err: { status?: number; code?: string }) =>
      err.status === 404 && err.code === 'PROJECT_NOT_FOUND',
  );

  // Attempting to link another author's project fails (409)
  await assert.rejects(
    () =>
      crm.convertLeadToAuthor(
        staff,
        lead.id,
        {
          expectedRevision: consulted.revision,
          projectId: 'PROJ-OTHER',
          authorizeProjectLink: true,
        },
        { idempotencyKey: 'conv-conflict-proj' },
      ),
    (err: { status?: number; code?: string }) =>
      err.status === 409 && err.code === 'PROJECT_AUTHOR_CONFLICT',
  );

  // Authorized transactional conversion succeeds
  const converted = await crm.convertLeadToAuthor(
    staff,
    lead.id,
    {
      expectedRevision: consulted.revision,
      publishingRequestId: request.id,
      projectId: 'PROJ-AUTH-1',
      authorizeProjectLink: true,
      customerAccountId: 'cus_medusa_101',
    },
    { idempotencyKey: 'conv-ok-1' },
  );

  assert.equal(converted.converted, true);
  assert.equal(converted.replayed, false);
  assert.equal(converted.lead.stage, 'converted');
  assert.equal(converted.lead.authorId, converted.author.id);
  assert.equal(converted.lead.consultations.length, 1); // preserved!
  assert.equal(converted.lead.events.length, 3); // created + consultation + converted
  assert.equal(converted.lead.internalNotes, 'High priority manuscript.');
  assert.equal(converted.linkedPublishingRequestId, request.id);
  assert.equal(converted.linkedProjectId, 'PROJ-AUTH-1');

  // Identity mapping prepared WITHOUT activating author workspace
  assert.equal(converted.identityMapping.authorWorkspaceEligible, false);
  assert.equal(converted.identityMapping.customerCapabilityIndependent, true);
  assert.equal(converted.identityMapping.customerAccountId, 'cus_medusa_101');
  assert.equal(converted.identityMapping.firebaseUid, null);

  // Linked publishing request now references the canonical authorId
  const updatedReq = await reqService.getPublishingRequest(staff, request.id);
  assert.equal(updatedReq.authorId, converted.author.id);

  // Idempotent retry replays cleanly with same authorId and zero duplicates
  const replayed = await crm.convertLeadToAuthor(
    staff,
    lead.id,
    {
      expectedRevision: consulted.revision,
      publishingRequestId: request.id,
      projectId: 'PROJ-AUTH-1',
      authorizeProjectLink: true,
      customerAccountId: 'cus_medusa_101',
    },
    { idempotencyKey: 'conv-ok-1' },
  );
  assert.equal(replayed.replayed, true);
  assert.equal(replayed.author.id, converted.author.id);

  // Second lead with same author email cannot create duplicate author profile unless linked explicitly
  const lead2 = (
    await crm.createLead(
      staff,
      {
        name: 'Ritu Verma',
        email: 'ritu@example.com',
        bookTitle: 'Second Novel',
      },
      { idempotencyKey: 'conv-lead-2' },
    )
  ).lead;

  await assert.rejects(
    () =>
      crm.convertLeadToAuthor(
        staff,
        lead2.id,
        { expectedRevision: 1 },
        { idempotencyKey: 'conv-dup-author' },
      ),
    (err: { status?: number; code?: string }) =>
      err.status === 409 && err.code === 'DUPLICATE_AUTHOR_PROFILE',
  );

  // Linking to existingAuthorId succeeds cleanly
  const linkedExisting = await crm.convertLeadToAuthor(
    staff,
    lead2.id,
    { expectedRevision: 1, existingAuthorId: converted.author.id },
    { idempotencyKey: 'conv-link-existing' },
  );
  assert.equal(linkedExisting.author.id, converted.author.id);
});

test('Fast Track 1B Offline Registration: fails closed without plan catalog, supports new/existing author & existing customer, validates paise, and NEVER activates workspace, payment, or projects', async () => {
  const db = makeSeedDb();
  const clock = makeClock();
  const staff = makeStaffActor();

  // Fail closed when canonical planCatalog is unavailable
  const unconfiguredReg = createOfflineAuthorRegistrationService({
    db,
    planCatalog: null,
    clock,
  });
  await assert.rejects(
    () =>
      unconfiguredReg.registerOfflineAuthor(
        staff,
        {
          registrationMode: 'new_author',
          source: 'offline',
          authorName: 'Suresh Menon',
          authorEmail: 'suresh@example.com',
          bookTitle: 'Coastal Winds',
          planId: 'infinity_v1',
          negotiatedAmountPaise: 1_800_000,
          advanceAmountPaise: 500_000,
          agreementRef: 'AGR-OFF-001',
          agreementStatus: 'draft',
          flexiblePaymentSchedule: {
            mode: 'advance',
            summary: 'Advance + balance',
            installments: [
              { label: 'Advance', amountPaise: 500_000 },
              { label: 'Balance', amountPaise: 1_300_000 },
            ],
          },
          coordinatorName: 'Meera Nair',
        },
        { idempotencyKey: 'reg-no-catalog' },
      ),
    (err: { status?: number; code?: string }) =>
      err.status === 503 && err.code === 'PLAN_CATALOG_UNAVAILABLE',
  );

  const regService = createOfflineAuthorRegistrationService({
    db,
    planCatalog: PLAN_CATALOG,
    clock,
    idGenerator: makeSeqId('REG'),
  });

  // Rejects mismatched installment sum (paise)
  await assert.rejects(
    () =>
      regService.registerOfflineAuthor(
        staff,
        {
          registrationMode: 'new_author',
          source: 'office',
          authorName: 'Suresh Menon',
          authorEmail: 'suresh@example.com',
          bookTitle: 'Coastal Winds',
          planId: 'infinity_v1',
          negotiatedAmountPaise: 1_800_000,
          advanceAmountPaise: 500_000,
          agreementRef: 'AGR-OFF-001',
          agreementStatus: 'draft',
          flexiblePaymentSchedule: {
            mode: 'advance',
            summary: 'Bad math',
            installments: [
              { label: 'Advance', amountPaise: 500_000 },
              { label: 'Balance', amountPaise: 1_000_000 },
            ],
          },
          coordinatorName: 'Meera Nair',
        },
        { idempotencyKey: 'reg-bad-sum' },
      ),
    (err: { status?: number; code?: string }) =>
      err.status === 400 && err.code === 'VALIDATION_ERROR',
  );

  // Rejects disallowed agreementStatus like signed / verified_execution
  await assert.rejects(
    () =>
      regService.registerOfflineAuthor(
        staff,
        {
          registrationMode: 'new_author',
          source: 'office',
          authorName: 'Suresh Menon',
          authorEmail: 'suresh@example.com',
          bookTitle: 'Coastal Winds',
          planId: 'infinity_v1',
          negotiatedAmountPaise: 1_800_000,
          advanceAmountPaise: 500_000,
          agreementRef: 'AGR-OFF-001',
          agreementStatus: 'signed' as never,
          flexiblePaymentSchedule: {
            mode: 'full',
            summary: 'Full',
            installments: [{ label: 'Full', amountPaise: 1_800_000 }],
          },
          coordinatorName: 'Meera Nair',
        },
        { idempotencyKey: 'reg-bad-status' },
      ),
    (err: { status?: number; code?: string }) =>
      err.status === 400 && err.code === 'VALIDATION_ERROR',
  );

  // 1. Register new offline author
  const newAuthorReg = await regService.registerOfflineAuthor(
    staff,
    {
      registrationMode: 'new_author',
      source: 'office',
      authorName: 'Suresh Menon',
      authorEmail: 'suresh@example.com',
      authorPhone: '+91 9111122222',
      bookTitle: 'Coastal Winds',
      planId: 'infinity_v1',
      negotiatedAmountPaise: 1_750_000,
      advanceAmountPaise: 500_000,
      agreementRef: 'AGR-OFF-001',
      agreementStatus: 'draft',
      flexiblePaymentSchedule: {
        mode: 'installments',
        summary: '3 installments',
        installments: [
          { label: 'Advance', amountPaise: 500_000, dueDate: '2026-12-10' },
          { label: 'Editorial', amountPaise: 625_000, dueDate: '2026-12-25' },
          { label: 'Pre-print', amountPaise: 625_000, dueDate: '2027-01-10' },
        ],
      },
      coordinatorName: 'Meera Nair',
    },
    { idempotencyKey: 'reg-new-1' },
  );

  assert.equal(newAuthorReg.created, true);
  assert.equal(newAuthorReg.registration.authorWorkspaceActivated, false);
  assert.equal(newAuthorReg.registration.paymentConfirmed, false);
  assert.equal(newAuthorReg.registration.projectCreated, false);
  assert.equal(newAuthorReg.publishingRequest.agreedTotalPaise, 1_750_000);
  assert.equal(newAuthorReg.publishingRequest.selectedPlanSnapshot.basePricePaise, 1_850_000);
  assert.equal(newAuthorReg.publishingRequest.agreementTerms.negotiatedDiscountPaise, 100_000);
  assert.equal(newAuthorReg.publishingRequest.paymentReady, false);
  assert.equal(newAuthorReg.publishingRequest.agreementExecuted, false);
  assert.equal(newAuthorReg.identityMapping.authorWorkspaceEligible, false);

  // Confirm ZERO projects were created
  const allProjects = await db.listCollection('projects');
  assert.equal(allProjects.length, 0);

  // 2. Register second book for existing author profile
  const existingAuthorReg = await regService.registerOfflineAuthor(
    staff,
    {
      registrationMode: 'existing_author',
      source: 'whatsapp',
      existingAuthorId: newAuthorReg.author.id,
      authorName: 'Suresh Menon',
      authorEmail: 'suresh@example.com',
      bookTitle: 'Coastal Winds Sequel',
      planId: 'elite_v1',
      negotiatedAmountPaise: 3_450_000,
      advanceAmountPaise: 1_000_000,
      agreementRef: 'AGR-OFF-002',
      agreementStatus: 'sent_for_signature',
      flexiblePaymentSchedule: {
        mode: 'advance',
        summary: 'Advance + balance',
        installments: [
          { label: 'Advance', amountPaise: 1_000_000 },
          { label: 'Balance', amountPaise: 2_450_000 },
        ],
      },
      coordinatorName: 'Meera Nair',
    },
    { idempotencyKey: 'reg-existing-1' },
  );
  assert.equal(existingAuthorReg.author.id, newAuthorReg.author.id);
  assert.equal(existingAuthorReg.author.linkedPublishingRequestIds.length, 2);

  // 3. Register existing bookstore customer — preserves independent customer capability without activating author workspace
  const existingCustomerReg = await regService.registerOfflineAuthor(
    staff,
    {
      registrationMode: 'existing_customer',
      source: 'existing_member',
      customerAccountId: 'cus_bookstore_777',
      authorName: 'Priya Nair',
      authorEmail: 'priya@example.com',
      bookTitle: 'Tea Garden Chronicles',
      planId: 'infinity_v1',
      negotiatedAmountPaise: 1_850_000,
      advanceAmountPaise: 0,
      agreementRef: 'AGR-OFF-003',
      agreementStatus: 'pending_canonical_verification',
      flexiblePaymentSchedule: {
        mode: 'full',
        summary: 'Full upon verification',
        installments: [{ label: 'Full', amountPaise: 1_850_000 }],
      },
      coordinatorName: 'Meera Nair',
    },
    { idempotencyKey: 'reg-cust-1' },
  );

  assert.equal(existingCustomerReg.identityMapping.customerAccountId, 'cus_bookstore_777');
  assert.equal(existingCustomerReg.identityMapping.bookstoreCustomerEligible, true);
  assert.equal(existingCustomerReg.identityMapping.customerCapabilityIndependent, true);
  assert.equal(existingCustomerReg.identityMapping.authorWorkspaceEligible, false);
});

test('Fast Track 1B Identity Verification: rejects unverified/mismatched Firebase UIDs and keeps verified UID preparation strictly inactive', async () => {
  const db = makeSeedDb();
  const clock = makeClock();
  const staff = makeStaffActor();

  const auth = makeMockAuth(
    {},
    {
      'uid-verified-1': {
        uid: 'uid-verified-1',
        email: 'maya@example.com',
        emailVerified: true,
        disabled: false,
      },
      'uid-other-email': {
        uid: 'uid-other-email',
        email: 'someoneelse@example.com',
        emailVerified: true,
        disabled: false,
      },
      'uid-unverified-email': {
        uid: 'uid-unverified-email',
        email: 'maya@example.com',
        emailVerified: false,
        disabled: false,
      },
    },
  );

  // Without identityVerifier -> fails closed (503 IDENTITY_VERIFIER_UNAVAILABLE)
  const regNoVerifier = createOfflineAuthorRegistrationService({
    db,
    planCatalog: PLAN_CATALOG,
    identityVerifier: null,
    clock,
  });
  await assert.rejects(
    () =>
      regNoVerifier.registerOfflineAuthor(
        staff,
        {
          registrationMode: 'new_author',
          source: 'offline',
          firebaseUid: 'uid-verified-1',
          authorName: 'Maya Kapoor',
          authorEmail: 'maya@example.com',
          bookTitle: 'Paper Lanterns',
          planId: 'infinity_v1',
          negotiatedAmountPaise: 1_850_000,
          advanceAmountPaise: 0,
          agreementRef: 'AGR-ID-1',
          agreementStatus: 'draft',
          flexiblePaymentSchedule: {
            mode: 'full',
            summary: 'Full',
            installments: [{ label: 'Full', amountPaise: 1_850_000 }],
          },
          coordinatorName: 'Meera Nair',
        },
        { idempotencyKey: 'id-no-verifier' },
      ),
    (err: { status?: number; code?: string }) =>
      err.status === 503 && err.code === 'IDENTITY_VERIFIER_UNAVAILABLE',
  );

  const identityVerifier = createFirebaseAuthIdentityVerifier(auth);
  const regWithVerifier = createOfflineAuthorRegistrationService({
    db,
    planCatalog: PLAN_CATALOG,
    identityVerifier,
    clock,
    idGenerator: makeSeqId('IDV'),
  });

  // Email mismatch -> rejected (403 UNVERIFIED_IDENTITY)
  await assert.rejects(
    () =>
      regWithVerifier.registerOfflineAuthor(
        staff,
        {
          registrationMode: 'new_author',
          source: 'offline',
          firebaseUid: 'uid-other-email',
          authorName: 'Maya Kapoor',
          authorEmail: 'maya@example.com',
          bookTitle: 'Paper Lanterns',
          planId: 'infinity_v1',
          negotiatedAmountPaise: 1_850_000,
          advanceAmountPaise: 0,
          agreementRef: 'AGR-ID-1',
          agreementStatus: 'draft',
          flexiblePaymentSchedule: {
            mode: 'full',
            summary: 'Full',
            installments: [{ label: 'Full', amountPaise: 1_850_000 }],
          },
          coordinatorName: 'Meera Nair',
        },
        { idempotencyKey: 'id-mismatch' },
      ),
    (err: { status?: number; code?: string }) =>
      err.status === 403 && err.code === 'UNVERIFIED_IDENTITY',
  );

  // Unverified email on Firebase Auth record -> rejected (403 UNVERIFIED_IDENTITY)
  await assert.rejects(
    () =>
      regWithVerifier.registerOfflineAuthor(
        staff,
        {
          registrationMode: 'new_author',
          source: 'offline',
          firebaseUid: 'uid-unverified-email',
          authorName: 'Maya Kapoor',
          authorEmail: 'maya@example.com',
          bookTitle: 'Paper Lanterns',
          planId: 'infinity_v1',
          negotiatedAmountPaise: 1_850_000,
          advanceAmountPaise: 0,
          agreementRef: 'AGR-ID-1',
          agreementStatus: 'draft',
          flexiblePaymentSchedule: {
            mode: 'full',
            summary: 'Full',
            installments: [{ label: 'Full', amountPaise: 1_850_000 }],
          },
          coordinatorName: 'Meera Nair',
        },
        { idempotencyKey: 'id-unverified-email' },
      ),
    (err: { status?: number; code?: string }) =>
      err.status === 403 && err.code === 'UNVERIFIED_IDENTITY',
  );

  // Independently verified UID succeeds — prepares inactive author_accounts/{uid} WITHOUT author role!
  const verifiedRes = await regWithVerifier.registerOfflineAuthor(
    staff,
    {
      registrationMode: 'existing_customer',
      source: 'existing_member',
      customerAccountId: 'cus_maya_01',
      firebaseUid: 'uid-verified-1',
      authorName: 'Maya Kapoor',
      authorEmail: 'maya@example.com',
      bookTitle: 'Paper Lanterns',
      planId: 'infinity_v1',
      negotiatedAmountPaise: 1_850_000,
      advanceAmountPaise: 0,
      agreementRef: 'AGR-ID-1',
      agreementStatus: 'draft',
      flexiblePaymentSchedule: {
        mode: 'full',
        summary: 'Full',
        installments: [{ label: 'Full', amountPaise: 1_850_000 }],
      },
      coordinatorName: 'Meera Nair',
    },
    { idempotencyKey: 'id-verified-ok' },
  );

  assert.equal(verifiedRes.identityMapping.firebaseUid, 'uid-verified-1');
  assert.equal(verifiedRes.identityMapping.firebaseUidVerified, true);
  assert.equal(verifiedRes.identityMapping.authorWorkspaceEligible, false);
  assert.equal(verifiedRes.identityMapping.entitlementStatus, 'not_invited');

  const preparedAccount = (await db.getDoc('author_accounts/uid-verified-1')).data();
  assert.ok(preparedAccount);
  assert.equal(preparedAccount.status, 'pending_invite');
  assert.equal(preparedAccount.authorWorkspaceEligible, false);
  assert.equal(preparedAccount.bookstoreCustomerEligible, true);
  assert.deepEqual(preparedAccount.roles, ['customer']); // NEVER grants 'author' role!
});

test('Fast Track 1B Security, Rollback, Concurrency, and Idempotency over HTTP API', async () => {
  const db = makeSeedDb();
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const auth = makeMockAuth({
    'token-admin': {
      uid: 'staff-admin-1',
      email: 'ops@astralinkpublishing.com',
      email_verified: true,
      exp: futureExp,
    },
    'token-editorial': {
      uid: 'editorial-1',
      email: 'editor@astralinkpublishing.com',
      email_verified: true,
      exp: futureExp,
    },
    'token-author': {
      uid: 'author-uid-1',
      email: 'author@example.com',
      email_verified: true,
      exp: futureExp,
    },
    'token-customer': {
      uid: 'cust-uid-1',
      email: 'reader@example.com',
      email_verified: true,
      exp: futureExp,
    },
    'token-revoked': { throwCode: 'auth/id-token-revoked' },
  });

  const handler = createCrmAndRegistrationApiHandler({
    db,
    auth,
    planCatalog: PLAN_CATALOG,
    clock: makeClock(),
    idGenerator: makeSeqId('API'),
  });

  // 1. Unauthorized access: anonymous (401), revoked (401), customer (403), author (403), editorial (403)
  assert.equal((await handler({ method: 'GET', url: '/api/v1/crm/leads' })).status, 401);
  assert.equal(
    (
      await handler({
        method: 'GET',
        url: '/api/v1/crm/leads',
        headers: { authorization: 'Bearer token-revoked' },
      })
    ).status,
    401,
  );
  for (const token of ['token-customer', 'token-author', 'token-editorial']) {
    const listRes = await handler({
      method: 'GET',
      url: '/api/v1/crm/leads',
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(listRes.status, 403);

    const regRes = await handler({
      method: 'POST',
      url: '/api/v1/author-registrations',
      headers: {
        authorization: `Bearer ${token}`,
        'idempotency-key': `unauth-${token}`,
      },
      body: {},
    });
    assert.equal(regRes.status, 403);
  }

  // 2. Idempotent create & payload mismatch
  const leadPayload = {
    name: 'Arjun Das',
    email: 'arjun@example.com',
    bookTitle: 'River Song',
  };
  const create1 = await handler({
    method: 'POST',
    url: '/api/v1/crm/leads',
    headers: {
      authorization: 'Bearer token-admin',
      'idempotency-key': 'idem-lead-1',
    },
    body: leadPayload,
  });
  assert.equal(create1.status, 201);

  const createReplay = await handler({
    method: 'POST',
    url: '/api/v1/crm/leads',
    headers: {
      authorization: 'Bearer token-admin',
      'idempotency-key': 'idem-lead-1',
    },
    body: leadPayload,
  });
  assert.equal(createReplay.status, 200);
  assert.equal(createReplay.body.lead.id, create1.body.lead.id);

  const createMismatch = await handler({
    method: 'POST',
    url: '/api/v1/crm/leads',
    headers: {
      authorization: 'Bearer token-admin',
      'idempotency-key': 'idem-lead-1',
    },
    body: { ...leadPayload, bookTitle: 'Different Title' },
  });
  assert.equal(createMismatch.status, 409);
  assert.equal(createMismatch.body.code, 'IDEMPOTENCY_PAYLOAD_MISMATCH');

  // 3. Concurrent optimistic concurrency conflict (stale expectedRevision -> 409)
  const leadId = create1.body.lead.id;
  const [updA, updB] = await Promise.all([
    handler({
      method: 'PATCH',
      url: `/api/v1/crm/leads/${leadId}`,
      headers: { authorization: 'Bearer token-admin' },
      body: { expectedRevision: 1, stage: 'contacted' },
    }),
    handler({
      method: 'PATCH',
      url: `/api/v1/crm/leads/${leadId}`,
      headers: { authorization: 'Bearer token-admin' },
      body: { expectedRevision: 1, stage: 'proposal' },
    }),
  ]);
  const statuses = [updA.status, updB.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  // 4. Transaction rollback on mid-transaction failure
  const beforeRollback = db.snapshotAll();
  db.setFailOnWritePath('crm_audit_logs/');
  const failedReg = await handler({
    method: 'POST',
    url: '/api/v1/author-registrations',
    headers: {
      authorization: 'Bearer token-admin',
      'idempotency-key': 'rollback-reg-1',
    },
    body: {
      registrationMode: 'new_author',
      source: 'offline',
      authorName: 'Rollback Author',
      authorEmail: 'rollback@example.com',
      bookTitle: 'Should Rollback',
      planId: 'infinity_v1',
      negotiatedAmountPaise: 1_850_000,
      advanceAmountPaise: 0,
      agreementRef: 'AGR-RB-1',
      agreementStatus: 'draft',
      flexiblePaymentSchedule: {
        mode: 'full',
        summary: 'Full',
        installments: [{ label: 'Full', amountPaise: 1_850_000 }],
      },
      coordinatorName: 'Meera Nair',
    },
  });
  db.setFailOnWritePath(null);
  assert.equal(failedReg.status, 500);
  // Entire database snapshot is completely untouched after rollback
  assert.deepEqual(db.snapshotAll(), beforeRollback);
});

test('Fast Track 1B Client Adapters: ConnectedCrmAdapter and ConnectedAuthorRegistrationAdapter fail closed when unconfigured or unauthenticated', async () => {
  const unconfiguredCrm = new ConnectedCrmAdapter({ apiBaseUrl: null });
  assert.equal(unconfiguredCrm.isConfigured, false);
  await assert.rejects(
    () => unconfiguredCrm.listLeads(),
    (err: unknown) =>
      err instanceof RepositoryAdapterError &&
      err.code === 'BACKEND_UNAVAILABLE' &&
      err.status === 503,
  );

  const unauthCrm = new ConnectedCrmAdapter({
    apiBaseUrl: 'https://api.astralink.local',
    getBearerToken: async () => null,
  });
  await assert.rejects(
    () => unauthCrm.listLeads(),
    (err: unknown) =>
      err instanceof RepositoryAdapterError &&
      err.code === 'UNAUTHENTICATED' &&
      err.status === 401,
  );

  const unconfiguredReg = new ConnectedAuthorRegistrationAdapter({ apiBaseUrl: null });
  assert.equal(unconfiguredReg.isConfigured, false);
  await assert.rejects(
    () => unconfiguredReg.listRegistrations(),
    (err: unknown) =>
      err instanceof RepositoryAdapterError &&
      err.code === 'BACKEND_UNAVAILABLE' &&
      err.status === 503,
  );
});
