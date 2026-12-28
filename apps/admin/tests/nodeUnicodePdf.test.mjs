import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeUnicodeAgreementPdfRenderer } from '../server/publishing-requests/node-unicode-pdf.mjs';
import {
  validatePdfBytes,
  validateSignatureAppearance,
} from '../server/publishing-requests/electronic-acceptance.mjs';

function makeSignature(typedName, email, offset) {
  const bytes = Buffer.alloc(3840);
  for (let i = 0; i < 60; i += 1) {
    bytes[(i + 10) * 40 + offset + Math.floor(i / 6)] = 0xff;
  }
  const appearance = validateSignatureAppearance({
    format: 'mono_bitmap_v1',
    data: bytes.toString('base64'),
  });
  return {
    typedName,
    verifiedEmail: email,
    signedAt: '2026-12-28T10:00:00.000Z',
    approvedRevision: 2,
    approvedCanonicalSha256: 'a'.repeat(64),
    consentText: 'I intend to sign this exact agreement electronically.',
    appearance,
  };
}

test('pure-Node Unicode PDF renderer handles English, Hindi/Devanagari, ₹, and visual signatures under 2 MB', async () => {
  const render = createNodeUnicodeAgreementPdfRenderer();
  const pdf = await render({
    executionRef: 'AST-TEST-UNICODE-R2',
    evidenceSha256: 'b'.repeat(64),
    payload: {
      authorName: 'श्रद्धा शर्मा',
      authorEmail: 'author@example.invalid',
      bookTitle: 'अपूर्ण प्रवास · Edition 1',
      approvedRevision: 2,
      selectedPlanSnapshot: {
        planName: 'Testing Plan',
        basePricePaise: 0,
        includedAuthorCopies: 5,
        royaltyTerms: '100% of Net Profit',
        publishingTimeline: 'Live testing workflow',
        includedServices: ['Instant ₹0 Workspace Activation', 'Full Author Portal Access'],
        deliverables: ['5 complimentary copies'],
      },
      negotiatedTerms: {
        agreedAmountPaise: 0,
        negotiatedDiscountPaise: 0,
        includedAuthorCopies: 5,
        royaltyTerms: '100% of Net Profit',
        publishingTimeline: 'Live testing workflow',
        flexiblePaymentSchedule: { summary: 'Zero-due live test', installments: [] },
      },
      legalDocument: {
        text: [
          'Publisher: Astralink Publishing',
          'Registered address: Jaipur, Rajasthan, India',
          'Email: astralinkpublishing@gmail.com',
          'Jurisdiction: Jaipur, Rajasthan',
          '',
          '1. Scope of Publishing',
          'This agreement covers हिंदी व English publication with fee ₹0 for internal testing.',
          '',
          '2. Rights & Royalty',
          'Author retains 100% copyright ownership at all times.',
        ].join('\n'),
      },
    },
    publisherSignature: makeSignature('Astralink Publishing Desk', 'admin@example.invalid', 4),
    authorSignature: makeSignature('श्रद्धा शर्मा', 'author@example.invalid', 16),
  });

  const validated = validatePdfBytes(pdf);
  assert.ok(validated.subarray(0, 5).toString() === '%PDF-');
  assert.ok(validated.subarray(-32).includes('%%EOF'));
  assert.ok(validated.length < 2_000_000, `PDF too large: ${validated.length} bytes`);
});

test('pure-Node Unicode PDF renderer fails closed on unsupported emoji glyphs', async () => {
  const render = createNodeUnicodeAgreementPdfRenderer();
  await assert.rejects(
    () =>
      render({
        executionRef: 'AST-TEST-EMOJI',
        payload: {
          authorName: 'Sample Author',
          bookTitle: 'Emoji Book 📚',
          approvedRevision: 1,
          selectedPlanSnapshot: { planName: 'Orbit', basePricePaise: 0 },
          legalDocument: { text: 'Agreement body text for emoji rejection verification.' },
        },
        publisherSignature: null,
        authorSignature: null,
      }),
    (err) => err?.code === 'PDF_SCRIPT_UNSUPPORTED',
  );
});
