import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const rules = readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8');
const blueprint = JSON.parse(readFileSync(new URL('./firebase-blueprint.json', import.meta.url), 'utf8'));

test('rules start with rules_version 2 and default-deny catch-all', () => {
  assert.match(rules, /^rules_version = '2';/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test('every collection in firebase-blueprint.json has an explicit match block in firestore.rules', () => {
  for (const path of Object.keys(blueprint.firestore)) {
    assert.ok(rules.includes(`match ${path}`), `Missing match block for ${path}`);
  }
});

test('Dirty Dozen #1-#4: blocks unauthenticated, unverified email spoofing, self-admin escalation, and blanket reads', () => {
  assert.ok(rules.includes('request.auth.token.email_verified == true'));
  assert.ok(!/allow (read|get|list):\s*if\s+isSignedIn\(\)\s*;/.test(rules));
  assert.ok(!/allow (read|write):\s*if\s+true\s*;/.test(rules));
  assert.match(
    rules,
    /match \/admins\/\{uid\}[\s\S]*?allow create: if isVerified\(\) && isValidId\(uid\) && isValidAdminUser\(incoming\(\), uid\) && hasValidAuditCreate\(incoming\(\)\) && isAdmin\(\);/,
  );
  assert.match(
    rules,
    /match \/agreement_settings\/\{settingId\}[\s\S]*?allow get: if isVerified\(\) && isValidId\(settingId\) && isAdmin\(\);[\s\S]*?allow list: if isAdmin\(\);[\s\S]*?allow delete: if false;/,
  );
});

test('Dirty Dozen #5-#8: enforces strict keys, identity binding, and server timestamp integrity', () => {
  assert.ok(rules.includes('data.keys().hasAll('));
  assert.ok(rules.includes('data.keys().hasOnly('));
  assert.ok(rules.includes('data.createdAt == request.time'));
  assert.ok(rules.includes('data.updatedAt == request.time'));
  assert.ok(rules.includes('data.updatedByUid == request.auth.uid'));
  assert.ok(rules.includes('incoming().diff(existing()).affectedKeys().hasOnly('));
  assert.ok(rules.includes('isValidAuthorBankDetails(data.bankDetails)'));
});

test('Dirty Dozen #9-#12: enforces referential integrity, append-only ledgers, ID regex, and bounded arrays/payloads', () => {
  assert.ok(rules.includes("id.matches('^[a-zA-Z0-9_\\\\-]+$')"));
  assert.ok(rules.includes('authorExists(incoming().authorId)'));
  assert.ok(rules.includes('projectExists(incoming().projectId)'));
  assert.ok(rules.includes('invoiceExists(incoming().invoiceId)'));
  assert.ok(rules.includes('isBoundedMapList(data.messages, 200)'));
  assert.ok(rules.includes('isBoundedMapList(data.defaultTermsSections, 30)'));
  assert.ok(rules.includes('isOptionalBoundedString(exec, \'authorSignatureDataUrl\', 120000)'));
  assert.ok(rules.includes('isOptionalBoundedString(exec, \'publisherSignatureDataUrl\', 120000)'));
  assert.match(rules, /match \/ledger_entries\/\{entryId\}[\s\S]*?allow update, delete: if false;/);
  assert.match(rules, /match \/expense_payments\/\{paymentId\}[\s\S]*?allow update, delete: if false;/);
  assert.match(rules, /match \/royalty_settlements\/\{settlementId\}[\s\S]*?allow update, delete: if false;/);
});

test('Dirty Dozen #13-#15: enforces multi-role Author Portal isolation, Agreement state machine, anti-tamper unlock, and anti-spoofing', () => {
  // Agreements validate structured terms, author details, anti-tamper editAudit, and digital execution maps strictly
  assert.ok(rules.includes('isValidAgreementTerms(data.snapshot.terms)'));
  assert.ok(rules.includes('isValidAgreementAuthorDetails(data.authorDetails)'));
  assert.ok(rules.includes('isValidAgreementEditAudit(data.editAudit)'));
  assert.ok(rules.includes('isValidAgreementExecution(data.execution)'));
  // Legacy author review remains supported; execution is server-only.
  assert.ok(rules.includes("existing().status == 'draft_link_created'"));
  assert.ok(rules.includes("existing().status == 'submitted_by_author'"));
  assert.ok(rules.includes("incoming().editAudit.unlockedBy == 'Author'"));
  assert.ok(rules.includes("incoming().status == 'submitted_by_author'"));
  assert.ok(rules.includes("existing().status != 'approved_by_admin'"));
  assert.ok(rules.includes("incoming().status == 'signed_and_executed'"));
  const agreementsBlock = rules.slice(rules.indexOf('match /agreements/{agreementId}'), rules.indexOf('match /invoices/{invoiceId}'));
  assert.ok(agreementsBlock.includes("(incoming().status != 'signed_and_executed' || existing().status == 'signed_and_executed')"));
  assert.ok(agreementsBlock.includes("isAdmin() && incoming().status != 'signed_and_executed'"));
  assert.ok(!agreementsBlock.includes('incoming().execution.authorConsent == true'));
  // Invoices & billing remain strictly admin-only
  assert.match(
    rules,
    /match \/invoices\/\{invoiceId\}[\s\S]*?allow get: if isVerified\(\) && isValidId\(invoiceId\) && isAdmin\(\);[\s\S]*?allow list: if isAdmin\(\);/,
  );
  // Author ticket creation checks authorRecordMatchesVerifiedEmail to block authorId spoofing
  assert.ok(rules.includes('authorRecordMatchesVerifiedEmail(incoming().authorId)'));
});

test('Dirty Dozen #16 (M03.2): Central Catalogue collections enforce strict server-only publication authority', () => {
  const serverOnlyPaths = [
    '/catalogue_books/{bookId}',
    '/catalogue_authors/{authorId}',
    '/catalogue_categories/{categoryId}',
    '/catalogue_collections/{collectionId}',
    '/catalogue_revisions/{revisionId}',
    '/catalogue_publications/{bookId}',
    '/catalogue_audit_logs/{eventId}',
    '/catalogue_medusa_links/{editionId}',
  ];
  for (const path of serverOnlyPaths) {
    assert.ok(blueprint.firestore[path], `Blueprint missing ${path}`);
    const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(rules, new RegExp(`match ${escaped}\\s*\\{\\s*allow read, write: if false;\\s*\\}`));
  }
});


test('ASM-01D: canonical execution archives and reference indexes are server only',()=>{
  for(const path of ['firestore.rules','docs/candidate-firestore.rules']){
    const source=readFileSync(new URL('./'+path,import.meta.url),'utf8');
    for(const collection of ['agreement_execution_archives','agreement_execution_references','agreement_finance_bindings','agreement_project_bindings','canonical_sandbox_webhook_events']){
      const start=source.indexOf('match /'+collection+'/');
      assert.ok(start>=0);
      assert.match(source.slice(start,start+200),/allow read, write: if false;/);
    }
  }
});

test('master terms revisions stay bounded and admin-only in both rulesets',()=>{
  for (const path of ['firestore.rules','docs/candidate-firestore.rules']) {
    const source = readFileSync(new URL('./'+path,import.meta.url),'utf8');
    const settings = source.slice(source.indexOf('match /agreement_settings/'),source.indexOf('match /authors/'));
    assert.ok(source.includes("isOptionalBoundedInt(data, 'defaultTermsVersion', 1, 2147483647)"));
    assert.ok(settings.includes("incoming().get('defaultTermsVersion', 1) <= 2"));
    assert.ok(settings.includes("incoming().get('defaultTermsVersion', 1) >= existing().get('defaultTermsVersion', 1)"));
    assert.ok(settings.includes("incoming().get('defaultTermsVersion', 1) == existing().get('defaultTermsVersion', 1) + 1"));
    assert.match(settings,/allow create:[^;]*isAdmin\(\);/);
    assert.match(settings,/allow update:[^;]*isAdmin\(\);/);
  }
});
