import type { Author } from '../authors/crmModel';
import type { EditionIsbnRecord } from '../projects/bookProductionModel';
import type { Project } from '../projects/projectModel';

export type CertificateLogoPlacement =
  | 'vertical_bottom_center'
  | 'horizontal_top_crest'
  | 'horizontal_bottom_center'
  | 'none';

export interface CertificateWordingPreset {
  id: string;
  label: string;
  heading: string;
  conferredPrefix: string;
  workPrefix: string;
  citationBody: string;
}

export const CERTIFICATE_ENGLISH_PRESETS: readonly CertificateWordingPreset[] = [
  {
    id: 'modern_literary',
    label: 'Modern Literary (Recommended)',
    heading: 'CERTIFICATE OF PUBLICATION',
    conferredPrefix: 'is proudly presented to',
    workPrefix: 'for the published work titled',
    citationBody:
      "This certificate recognizes the official publication of this book under Astralink Publishing, honoring the author's original voice, creative discipline, and enduring contribution to contemporary literature.",
  },
  {
    id: 'refined_accolade',
    label: 'Accolade of Authorship (Refined)',
    heading: 'ACCOLADE OF AUTHORSHIP',
    conferredPrefix: 'is hereby conferred upon',
    workPrefix: 'for the literary work titled',
    citationBody:
      "Presented in recognition of the author's literary craft, creative vision, and thoughtful contribution to contemporary writing, officially published under the imprint of Astralink Publishing.",
  },
  {
    id: 'academic_volume',
    label: 'Academic & Non-Fiction',
    heading: 'CERTIFICATE OF PUBLICATION',
    conferredPrefix: 'is formally awarded to',
    workPrefix: 'in recognition of the authored volume',
    citationBody:
      "This record confirms the editorial completion and official publication of this volume by Astralink Publishing, acknowledging the author's research, clarity of thought, and scholarly contribution.",
  },
];

/**
 * Completely separate from Agreement settings (`certificate_settings/default`).
 * Every display field can be edited or left empty; empty fields are cleanly omitted on render.
 */
export interface CertificateMasterSettings {
  verticalLogoDataUrl?: string;
  horizontalLogoDataUrl?: string;
  logoPlacement: CertificateLogoPlacement;
  heading: string;
  conferredPrefix: string;
  workPrefix: string;
  defaultCitationBody: string;
  showQrCode: boolean;
  verificationBaseUrl: string;
  signatoryName: string;
  signatoryDesignation: string;
  signatureDataUrl?: string;
  publisherName: string;
  publisherTagline: string;
  publisherAddress: string;
  publisherEmail: string;
  publisherWebsite: string;
  updatedAt?: string;
}

export const DEFAULT_CERTIFICATE_MASTER_SETTINGS: CertificateMasterSettings = {
  verticalLogoDataUrl: '',
  horizontalLogoDataUrl: '',
  logoPlacement: 'vertical_bottom_center',
  heading: CERTIFICATE_ENGLISH_PRESETS[0].heading,
  conferredPrefix: CERTIFICATE_ENGLISH_PRESETS[0].conferredPrefix,
  workPrefix: CERTIFICATE_ENGLISH_PRESETS[0].workPrefix,
  defaultCitationBody: CERTIFICATE_ENGLISH_PRESETS[0].citationBody,
  showQrCode: true,
  verificationBaseUrl: 'https://astralink.in/verify',
  signatoryName: 'Mayank Kumar Sharma',
  signatoryDesignation: 'Editor-in-Chief',
  signatureDataUrl: '',
  publisherName: 'ASTRALINK PUBLISHING',
  publisherTagline: 'Independent National & International Publishing House',
  publisherAddress:
    '16-A, Shankar Vihar Vistar, Behind Riddhi Siddhi, Gopalpura Bypass, Jaipur, Rajasthan - 302018',
  publisherEmail: 'astralink@outlook.in',
  publisherWebsite: 'www.astralink.in',
};

export type CertificateIssueStatus = 'draft' | 'issued' | 'revoked';

export interface BookCertificateRecord {
  certificateId: string;
  projectId: string;
  authorId: string;
  status: CertificateIssueStatus;
  authorDisplayName: string;
  bookDisplayTitle: string;
  isbn: string;
  editionLabel: string;
  formatLabel: string;
  publicationYear: string;
  headingOverride?: string;
  conferredPrefixOverride?: string;
  workPrefixOverride?: string;
  citationBody: string;
  showQrOverride?: boolean;
  customPdfDataUrl?: string;
  customPdfFileName?: string;
  issuedAt?: string;
  updatedAt?: string;
}

export interface PublicCertificateVerification {
  verified: boolean;
  certificateId: string;
  bookTitle: string;
  authorName: string;
  isbn?: string;
  edition?: string;
  format?: string;
  publicationYear?: string;
  issuedAt?: string;
  publisherName: string;
  publisherWebsite?: string;
  storeLinks?: Array<{ platform: string; label: string; url: string }>;
}

const PREVIEW_MASTER_KEY = 'astralink.certificates.masterSettings.v1';
const PREVIEW_RECORDS_KEY = 'astralink.certificates.recordsByProject.v1';

export function hasNonLatinCharacters(value: string): boolean {
  return /[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F]/.test(value || '');
}

export function buildPublicVerificationUrl(
  baseUrl: string,
  certificateId: string,
): string {
  const cleanBase = (baseUrl || 'https://astralink.in/verify').trim().replace(/\/+$/, '');
  const cleanId = (certificateId || 'AST-CERT-PREVIEW').trim();
  return `${cleanBase}/${encodeURIComponent(cleanId)}`;
}

export function formatEditionFormatsLabel(project: Project): string {
  const formats = Array.from(new Set((project.editions ?? []).map((e) => e.format)));
  if (formats.length === 0) return 'Paperback';
  const labels = formats.map((f) =>
    f === 'ebook' ? 'eBook' : f === 'hardcover' ? 'Hardcover' : 'Paperback',
  );
  return labels.join(' & ');
}

export function extractPrimaryProjectIsbn(
  project: Project,
  isbnRecords?: Record<string, EditionIsbnRecord>,
): string {
  if (isbnRecords) {
    for (const rec of Object.values(isbnRecords)) {
      if (rec?.isbnNumber?.trim()) return rec.isbnNumber.trim();
    }
  }
  for (const ed of project.editions ?? []) {
    const candidate = (ed as { isbn?: string }).isbn;
    if (candidate?.trim()) return candidate.trim();
  }
  return '';
}

export function createInitialBookCertificateDraft(params: {
  project: Project;
  author?: Author | null;
  isbnRecords?: Record<string, EditionIsbnRecord>;
  master: CertificateMasterSettings;
  existing?: BookCertificateRecord | null;
}): BookCertificateRecord {
  const { project, author, isbnRecords, master, existing } = params;
  if (existing) return existing;
  const year = String(new Date(Date.now() + 330 * 60 * 1000).getUTCFullYear());
  const suffix = project.id.replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase() || '0001';
  return {
    certificateId: `AST-CERT-${year}-${suffix}`,
    projectId: project.id,
    authorId: project.authorId,
    status: 'draft',
    authorDisplayName: (author?.penName || author?.name || '').trim(),
    bookDisplayTitle: (project.title || '').trim(),
    isbn: extractPrimaryProjectIsbn(project, isbnRecords),
    editionLabel: 'First Edition',
    formatLabel: formatEditionFormatsLabel(project),
    publicationYear: year,
    citationBody: master.defaultCitationBody,
  };
}

export function readPreviewCertificateMasterSettings(): CertificateMasterSettings {
  if (typeof localStorage === 'undefined') return DEFAULT_CERTIFICATE_MASTER_SETTINGS;
  try {
    const parsed = JSON.parse(localStorage.getItem(PREVIEW_MASTER_KEY) ?? 'null');
    if (!parsed || typeof parsed !== 'object') return DEFAULT_CERTIFICATE_MASTER_SETTINGS;
    return { ...DEFAULT_CERTIFICATE_MASTER_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_CERTIFICATE_MASTER_SETTINGS;
  }
}

export function writePreviewCertificateMasterSettings(
  next: CertificateMasterSettings,
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PREVIEW_MASTER_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota warnings
  }
}

export function readPreviewBookCertificates(): Record<string, BookCertificateRecord> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(PREVIEW_RECORDS_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writePreviewBookCertificate(record: BookCertificateRecord): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const all = readPreviewBookCertificates();
    all[record.projectId] = record;
    localStorage.setItem(PREVIEW_RECORDS_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota warnings
  }
}
