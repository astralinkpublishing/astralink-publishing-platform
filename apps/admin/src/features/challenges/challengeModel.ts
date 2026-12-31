import type { BookCertificateRecord } from '../certificates/certificateModel';
import { computePlanTaxBreakdown } from '../plans/planCatalogModel';
import type { PlanGstMode, PlanTaxBreakdown } from '../plans/planCatalogModel';

export type ChallengeLanguage = 'Hindi' | 'English' | 'Bilingual';
export type ChallengeLifecycleStatus =
  | 'draft'
  | 'open'
  | 'review_in_progress'
  | 'published'
  | 'closed';

export type ChallengeSubmissionState =
  | 'awaiting_submission'
  | 'submitted'
  | 'revision_requested'
  | 'approved'
  | 'rejected';

export interface WritingChallengeRecord {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  theme: string;
  genre: string;
  language: ChallengeLanguage;
  status: ChallengeLifecycleStatus;
  flyerImageUrl: string;
  showFlyerOnHomepage: boolean;
  entryFeePaise: number;
  gstMode: PlanGstMode;
  includesPrintCopy: boolean;
  maxWordCount: number;
  submissionDeadline: string;
  expectedPublicationDate: string;
  deliverables: string[];
  rulesAndGuidelines: string;
  anthologyIsbn?: string;
  liveStoreUrl?: string;
  participantsCount: number;
  approvedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChallengeParticipantEntry {
  id: string;
  challengeId: string;
  challengeSlug: string;
  challengeTitle: string;
  userUid?: string;
  authorId?: string;
  authorName: string;
  penName: string;
  email: string;
  phone: string;
  state: string;
  shippingAddress: string;
  paymentStatus: 'paid' | 'free';
  amountPaidPaise: number;
  paymentMethod: string;
  paymentReference: string;
  invoiceId?: string;
  invoiceNumber?: string;
  writeupTitle: string;
  writeupBody: string;
  authorShortBio: string;
  wordCount: number;
  submittedAt?: string;
  submissionState: ChallengeSubmissionState;
  editorialNote?: string;
  certificateId?: string;
  certificateIssuedAt?: string;
  courierName?: string;
  trackingNumber?: string;
  expectedPublicationDate?: string;
  anthologyIsbn?: string;
  liveStoreUrl?: string;
  joinedAt: string;
  updatedAt: string;
}

export function slugifyChallenge(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || `challenge-${Date.now().toString(36)}`
  );
}

export function countChallengeWords(text: string): number {
  const trimmed = (text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function computeChallengeFeeBreakdown(
  entryFeePaise: number,
  gstMode: PlanGstMode,
): PlanTaxBreakdown {
  return computePlanTaxBreakdown(entryFeePaise, gstMode, 0);
}

export function buildAnthologyManuscriptCompilation(
  challenge: WritingChallengeRecord,
  entries: readonly ChallengeParticipantEntry[],
): string {
  const approved = entries.filter((e) => e.submissionState === 'approved' && e.writeupBody.trim());
  const header = [
    `========================================================================`,
    `ASTRALINK PUBLISHING — ANTHOLOGY COMPILATION MANUSCRIPT`,
    `Title: ${challenge.title}`,
    `Theme / Genre: ${challenge.theme} (${challenge.genre}) · Language: ${challenge.language}`,
    `Expected Publication: ${challenge.expectedPublicationDate}`,
    ...(challenge.anthologyIsbn ? [`ISBN: ${challenge.anthologyIsbn}`] : []),
    `Total Selected Co-Authors: ${approved.length}`,
    `========================================================================`,
    '',
  ].join('\n');

  if (approved.length === 0) {
    return `${header}\nNo approved write-ups yet.\n`;
  }

  const sections = approved.map((entry, idx) => {
    const displayAuthor = entry.penName.trim() || entry.authorName.trim();
    return [
      `------------------------------------------------------------------------`,
      `CHAPTER / ENTRY #${idx + 1}: ${entry.writeupTitle || 'Untitled Submission'}`,
      `Co-Author: ${displayAuthor} (${entry.authorName})`,
      `------------------------------------------------------------------------`,
      '',
      entry.writeupBody.trim(),
      '',
      entry.authorShortBio.trim() ? `[About the Author]\n${entry.authorShortBio.trim()}\n` : '',
    ]
      .filter(Boolean)
      .join('\n');
  });

  return `${header}\n${sections.join('\n\n')}`;
}

export function toCoAuthorCertificateRecord(params: {
  challenge: Pick<
    WritingChallengeRecord,
    'id' | 'title' | 'anthologyIsbn' | 'expectedPublicationDate' | 'includesPrintCopy'
  >;
  entry: ChallengeParticipantEntry;
}): BookCertificateRecord {
  const { challenge, entry } = params;
  const yearMatch = /\b(20\d{2})\b/.exec(
    challenge.expectedPublicationDate || entry.certificateIssuedAt || '',
  );
  const pubYear = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
  const certId =
    entry.certificateId ||
    `AST-CHCERT-${pubYear}-${entry.id.replace(/[^A-Za-z0-9]/g, '').slice(-5).toUpperCase()}`;

  const displayAuthor = entry.penName.trim() || entry.authorName.trim();
  return {
    certificateId: certId,
    projectId: challenge.id,
    authorId: entry.authorId || entry.id,
    status: 'issued',
    authorDisplayName: displayAuthor,
    bookDisplayTitle: challenge.title,
    isbn: challenge.anthologyIsbn || entry.anthologyIsbn || '',
    editionLabel: 'First Anthology Edition',
    formatLabel: challenge.includesPrintCopy ? 'Paperback Anthology' : 'Anthology Edition',
    publicationYear: pubYear,
    headingOverride: 'CERTIFICATE OF CO-AUTHORSHIP',
    conferredPrefixOverride: 'is proudly presented to',
    workPrefixOverride: 'for the selected contribution in the published anthology',
    citationBody: entry.writeupTitle?.trim()
      ? `Awarded in recognition of the selected literary contribution "${entry.writeupTitle.trim()}", officially compiled and published under the imprint of Astralink Publishing.`
      : 'Awarded in recognition of the selected literary contribution compiled and published in this official anthology under the imprint of Astralink Publishing.',
    issuedAt: entry.certificateIssuedAt || new Date().toISOString(),
  };
}

export const DEFAULT_STARTER_CHALLENGES: WritingChallengeRecord[] = [
  {
    id: 'CHL-2027-VOICES',
    slug: 'echoes-of-new-india-2027',
    title: 'Echoes of New India — National Poetry & Story Challenge',
    subtitle: 'Multi-author ISBN anthology celebrating contemporary voices in Hindi & English',
    theme: 'Hope, Heritage & Modern Life',
    genre: 'Poetry & Short Stories',
    language: 'Bilingual',
    status: 'open',
    flyerImageUrl: '',
    showFlyerOnHomepage: false,
    entryFeePaise: 49900,
    gstMode: 'inclusive_18',
    includesPrintCopy: true,
    maxWordCount: 1200,
    submissionDeadline: '2027-02-15',
    expectedPublicationDate: 'March 2027',
    deliverables: [
      'Publication in official Government-ISBN Paperback & eBook Anthology',
      '1 Complimentary Printed Anthology Book delivered to your doorstep',
      'QR-Verified Co-Author Certificate of Publication',
      'Dedicated Author Bio & Photograph printed alongside your work',
      'Amazon India, Flipkart & Sterling Store nationwide listing',
    ],
    rulesAndGuidelines:
      'Submit 1 original unpublished poem (up to 40 lines) or short story (up to 1,200 words) in Hindi or English along with a 50-word third-person author bio.',
    anthologyIsbn: '',
    liveStoreUrl: '',
    participantsCount: 0,
    approvedCount: 0,
    createdAt: '2026-12-31T10:00:00.000Z',
    updatedAt: '2026-12-31T10:00:00.000Z',
  },
];

const PREVIEW_CHALLENGES_KEY = 'astralink.challenges.catalog.v1';
const PREVIEW_CHALLENGE_ENTRIES_KEY = 'astralink.challenges.entries.v1';

export function readPreviewChallenges(): WritingChallengeRecord[] {
  if (typeof localStorage === 'undefined') return DEFAULT_STARTER_CHALLENGES;
  try {
    const parsed = JSON.parse(localStorage.getItem(PREVIEW_CHALLENGES_KEY) ?? 'null');
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_STARTER_CHALLENGES;
  } catch {
    return DEFAULT_STARTER_CHALLENGES;
  }
}

export function writePreviewChallenges(next: WritingChallengeRecord[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PREVIEW_CHALLENGES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota warnings
  }
}

export function readPreviewChallengeEntries(): ChallengeParticipantEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(PREVIEW_CHALLENGE_ENTRIES_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writePreviewChallengeEntries(next: ChallengeParticipantEntry[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PREVIEW_CHALLENGE_ENTRIES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota warnings
  }
}
