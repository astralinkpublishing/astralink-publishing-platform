import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTransactionalFirestoreAdapter } from '../server/foundation/transactions.mjs';
import { createSupportService } from '../server/support/supportService.mjs';

test('Support backend allocates sequential AST-SUP-001 IDs, isolates internal staff notes, notifies authors, and reopens on author reply', async () => {
  const nowMs = Date.now();
  const db = createTransactionalFirestoreAdapter({
    'crm_authors/AST-AT-001': {
      id: 'AST-AT-001',
      name: 'Ananya Verma',
      email: 'ananya@example.in',
      portalEmail: 'ananya@example.in',
      mobileNumber: '+91 9829011223',
    },
    'author_accounts/uid-ananya': {
      firebaseUid: 'uid-ananya',
      authorId: 'AST-AT-001',
      verifiedEmail: 'ananya@example.in',
      status: 'active',
      authorWorkspaceEligible: true,
    },
    'projects/PROJ-1': {
      id: 'PROJ-1',
      authorId: 'AST-AT-001',
      title: 'The Quiet River',
    },
  });

  const service = createSupportService({
    db,
    clock: () => new Date('2026-12-29T15:30:00.000Z'),
  });

  const authorActor = {
    uid: 'uid-ananya',
    email: 'ananya@example.in',
    emailVerified: true,
    role: 'author',
    authorId: 'AST-AT-001',
    tokenExpiresAtMs: nowMs + 3_600_000,
  };
  const otherAuthorActor = {
    uid: 'uid-other',
    email: 'other@example.in',
    emailVerified: true,
    role: 'customer',
    authorId: null,
    tokenExpiresAtMs: nowMs + 3_600_000,
  };
  const adminActor = {
    uid: 'uid-admin',
    email: 'admin@astralink.in',
    emailVerified: true,
    role: 'admin',
    authorId: null,
    tokenExpiresAtMs: nowMs + 3_600_000,
  };

  // 1. Author opens ticket -> gets AST-SUP-001
  const created = await service.createAuthorTicket(
    authorActor,
    {
      projectId: 'PROJ-1',
      subject: 'Cover proof update',
      category: 'Manuscript or design',
      priority: 'high',
      message: 'Can we use a warm copper title font?',
    },
    nowMs,
  );
  assert.equal(created.ticket.id, 'AST-SUP-001');
  assert.equal(created.ticket.state, 'open');
  assert.equal(created.ticket.messages.length, 1);

  // 2. Another author cannot see or reply to AST-SUP-001
  const otherList = await service.listAuthorTickets(otherAuthorActor, nowMs);
  assert.equal(otherList.items.length, 0);
  await assert.rejects(() =>
    service.replyAuthorTicket(otherAuthorActor, 'AST-SUP-001', { message: 'Intruder' }, nowMs),
  );

  // 3. Admin adds a private staff note -> visible to staff, hidden from Author Portal
  const withNote = await service.updateStaffTicket(
    adminActor,
    'AST-SUP-001',
    {
      expectedRevision: 1,
      text: 'INTERNAL-ONLY: Check cover slot 2 with design desk.',
      internal: true,
    },
    nowMs,
  );
  assert.equal(withNote.ticket.messages.length, 2);

  const authorAfterNote = await service.listAuthorTickets(authorActor, nowMs);
  assert.equal(authorAfterNote.items.length, 1);
  assert.equal(authorAfterNote.items[0].messages.length, 1);
  assert.equal(
    JSON.stringify(authorAfterNote.items).includes('INTERNAL-ONLY'),
    false,
  );

  // 4. Cannot resolve without a public reply
  await assert.rejects(() =>
    service.updateStaffTicket(
      adminActor,
      'AST-SUP-001',
      { expectedRevision: 2, state: 'resolved' },
      nowMs,
    ),
  );

  // 5. Admin sends public reply & marks resolved
  const resolved = await service.updateStaffTicket(
    adminActor,
    'AST-SUP-001',
    {
      expectedRevision: 2,
      text: 'We have updated Option 2 with the copper serif font!',
      internal: false,
      state: 'resolved',
    },
    nowMs,
  );
  assert.equal(resolved.ticket.state, 'resolved');

  const authorAfterReply = await service.listAuthorTickets(authorActor, nowMs);
  assert.equal(authorAfterReply.items[0].messages.length, 2);
  assert.equal(authorAfterReply.items[0].state, 'resolved');

  // 6. Author sends follow-up reply -> automatically reopens to in_progress
  const reopened = await service.replyAuthorTicket(
    authorActor,
    'AST-SUP-001',
    { message: 'Thank you! One small question about the back cover blurb.' },
    nowMs,
  );
  assert.equal(reopened.ticket.state, 'in_progress');
  assert.equal(reopened.ticket.messages.length, 3);

  // 7. Staff creates a second ticket -> gets AST-SUP-002
  const second = await service.createStaffTicket(
    adminActor,
    {
      authorId: 'AST-AT-001',
      projectId: 'PROJ-1',
      subject: 'Author copies address confirmation',
      category: 'Dispatch',
      priority: 'normal',
      message: 'Please confirm your PIN code before dispatch.',
    },
    nowMs,
  );
  assert.equal(second.ticket.id, 'AST-SUP-002');
  assert.equal(second.ticket.state, 'awaiting_author');
});
