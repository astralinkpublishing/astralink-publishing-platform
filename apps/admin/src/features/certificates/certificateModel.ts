import type { Author } from '../authors/crmModel';
import type { EditionIsbnRecord } from '../projects/bookProductionModel';
import type { Project } from '../projects/projectModel';

export type CertificateTemplateId =
  | 'vertical_sovereign_charter'
  | 'vertical_university_convocation'
  | 'vertical_heritage_laureate'
  | 'horizontal_imperial_diploma'
  | 'horizontal_presidential_guild';

export type CertificateFontSuiteId =
  | 'oxford_diploma'
  | 'roman_chancery'
  | 'cambridge_script'
  | 'modern_laureate';

export type CertificateContentDensity = 'compact' | 'balanced' | 'grand';

export type CertificateLogoPlacement =
  | 'vertical_bottom_center'
  | 'horizontal_top_crest'
  | 'horizontal_bottom_center'
  | 'none';

export interface CertificateTemplateDescriptor {
  id: CertificateTemplateId;
  label: string;
  shortLabel: string;
  orientation: 'portrait' | 'landscape';
  subtitle: string;
}

export const CERTIFICATE_TEMPLATES: readonly CertificateTemplateDescriptor[] = [
  {
    id: 'vertical_sovereign_charter',
    label: 'Vertical 1 · Sovereign Guilloché Charter',
    shortLabel: 'V1 · Sovereign',
    orientation: 'portrait',
    subtitle: 'Royal navy-gold ribbons, corner rosettes & octagonal ISBN plaque',
  },
  {
    id: 'vertical_university_convocation',
    label: 'Vertical 2 · Royal University Convocation',
    shortLabel: 'V2 · University',
    orientation: 'portrait',
    subtitle: 'Classical double-pillar academic border, laurel crest & crimson-ink name',
  },
  {
    id: 'vertical_heritage_laureate',
    label: 'Vertical 3 · Heritage Literary Laureate',
    shortLabel: 'V3 · Heritage',
    orientation: 'portrait',
    subtitle: 'Midnight navy mat surround with scalloped gold inner vellum frame',
  },
  {
    id: 'horizontal_imperial_diploma',
    label: 'Horizontal 1 · Imperial Convocation Diploma',
    shortLabel: 'H1 · Imperial',
    orientation: 'landscape',
    subtitle: 'Wide A4 university degree layout with sweeping calligraphic stage',
  },
  {
    id: 'horizontal_presidential_guild',
    label: 'Horizontal 2 · Presidential Guild Award',
    shortLabel: 'H2 · Guild Spine',
    orientation: 'landscape',
    subtitle: 'Royal navy left architectural spine with gold seal & cream charter stage',
  },
] as const;

export interface CertificateFontSuiteDescriptor {
  id: CertificateFontSuiteId;
  label: string;
  headingFamily: string;
  authorFamily: string;
  authorItalic: boolean;
  authorWeight: number;
  titleFamily: string;
  bodyFamily: string;
}

export const CERTIFICATE_FONT_SUITES: readonly CertificateFontSuiteDescriptor[] = [
  {
    id: 'oxford_diploma',
    label: 'Oxford Convocation (Cinzel Decorative + Great Vibes Script + EB Garamond)',
    headingFamily: '"Cinzel Decorative", Cinzel, "Palatino Linotype", Georgia, serif',
    authorFamily: '"Great Vibes", "Cormorant Garamond", Georgia, serif',
    authorItalic: false,
    authorWeight: 400,
    titleFamily: '"EB Garamond", "Playfair Display", Georgia, serif',
    bodyFamily: '"EB Garamond", "Palatino Linotype", Georgia, serif',
  },
  {
    id: 'roman_chancery',
    label: 'Roman Engraved Charter (Cinzel + Cormorant Chancery + Libre Baskerville)',
    headingFamily: 'Cinzel, "Palatino Linotype", Georgia, serif',
    authorFamily: '"Cormorant Garamond", "Playfair Display", Georgia, serif',
    authorItalic: true,
    authorWeight: 700,
    titleFamily: '"Cormorant Garamond", Georgia, serif',
    bodyFamily: '"Libre Baskerville", "EB Garamond", Georgia, serif',
  },
  {
    id: 'cambridge_script',
    label: 'Cambridge Regal Script (Cinzel + Alex Brush Diploma + Cormorant)',
    headingFamily: 'Cinzel, Georgia, serif',
    authorFamily: '"Alex Brush", "Great Vibes", Georgia, serif',
    authorItalic: false,
    authorWeight: 400,
    titleFamily: '"Playfair Display", "EB Garamond", Georgia, serif',
    bodyFamily: '"Cormorant Garamond", "EB Garamond", Georgia, serif',
  },
  {
    id: 'modern_laureate',
    label: 'Modern Literary Laureate (Playfair Display + EB Garamond)',
    headingFamily: '"Playfair Display", Cinzel, Georgia, serif',
    authorFamily: '"Playfair Display", "Cormorant Garamond", Georgia, serif',
    authorItalic: true,
    authorWeight: 700,
    titleFamily: '"Playfair Display", Georgia, serif',
    bodyFamily: '"EB Garamond", Georgia, serif',
  },
] as const;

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
    conferredPrefix: 'is proudly conferred upon',
    workPrefix: 'for the published literary work titled',
    citationBody:
      "This charter certifies the official publication of this work under the imprint of Astralink Publishing, honoring the author's original literary voice, creative discipline, and enduring contribution to contemporary letters.",
  },
  {
    id: 'refined_accolade',
    label: 'Accolade of Authorship',
    heading: 'ACCOLADE OF AUTHORSHIP',
    conferredPrefix: 'is hereby awarded with distinction to',
    workPrefix: 'in recognition of the authored book',
    citationBody:
      "Presented in recognition of the author's literary craftsmanship, creative vision, and thoughtful contribution to contemporary writing, officially published and catalogued by Astralink Publishing.",
  },
  {
    id: 'academic_volume',
    label: 'University & Scholarly Edition',
    heading: 'CHARTER OF PUBLICATION',
    conferredPrefix: 'is formally presented to',
    workPrefix: 'for the scholarly volume titled',
    citationBody:
      "This record attests to the editorial completion and formal publication of this volume by Astralink Publishing, acknowledging the author's research rigor, clarity of exposition, and academic contribution.",
  },
];

export interface CertificateMasterSettings {
  templateId?: CertificateTemplateId;
  fontSuiteId?: CertificateFontSuiteId;
  headingScalePct?: number;
  authorNameScalePct?: number;
  bookTitleScalePct?: number;
  bodyScalePct?: number;
  contentDensity?: CertificateContentDensity;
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

export function resolveDefaultVerificationBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const { origin, hostname, protocol } = window.location;
    if (
      /^https?:$/i.test(protocol) &&
      hostname !== 'localhost' &&
      hostname !== '127.0.0.1'
    ) {
      if (hostname.startsWith('admin.')) {
        return `${protocol}//${hostname.slice('admin.'.length)}/verify`;
      }
      return `${origin.replace(/\/+$/, '')}/verify`;
    }
  }
  return 'https://astralink.in/verify';
}

export const DEFAULT_CERTIFICATE_MASTER_SETTINGS: CertificateMasterSettings = {
  templateId: 'vertical_sovereign_charter',
  fontSuiteId: 'oxford_diploma',
  headingScalePct: 100,
  authorNameScalePct: 108,
  bookTitleScalePct: 104,
  bodyScalePct: 102,
  contentDensity: 'balanced',
  verticalLogoDataUrl: '',
  horizontalLogoDataUrl: '',
  logoPlacement: 'vertical_bottom_center',
  heading: CERTIFICATE_ENGLISH_PRESETS[0].heading,
  conferredPrefix: CERTIFICATE_ENGLISH_PRESETS[0].conferredPrefix,
  workPrefix: CERTIFICATE_ENGLISH_PRESETS[0].workPrefix,
  defaultCitationBody: CERTIFICATE_ENGLISH_PRESETS[0].citationBody,
  showQrCode: true,
  verificationBaseUrl: resolveDefaultVerificationBaseUrl(),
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
  templateIdOverride?: CertificateTemplateId;
  fontSuiteIdOverride?: CertificateFontSuiteId;
  headingScaleOverride?: number;
  authorNameScaleOverride?: number;
  bookTitleScaleOverride?: number;
  bodyScaleOverride?: number;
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

export function clampCertificateScale(value: number | undefined, fallback = 100): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(135, Math.max(80, Math.round(value)));
}

export function isLandscapeCertificateTemplate(templateId?: CertificateTemplateId): boolean {
  return (
    templateId === 'horizontal_imperial_diploma' ||
    templateId === 'horizontal_presidential_guild'
  );
}

export function getCertificateFontSuite(
  suiteId?: CertificateFontSuiteId,
): CertificateFontSuiteDescriptor {
  return (
    CERTIFICATE_FONT_SUITES.find((s) => s.id === suiteId) ?? CERTIFICATE_FONT_SUITES[0]
  );
}

export function hasNonLatinCharacters(value: string): boolean {
  return /[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F]/.test(value || '');
}

export function buildPublicVerificationUrl(
  baseUrl: string | undefined,
  certificateId: string,
): string {
  const trimmedBase = (baseUrl || '').trim();
  const useLiveOriginFallback =
    !trimmedBase ||
    (trimmedBase === 'https://astralink.in/verify' &&
      typeof window !== 'undefined' &&
      window.location?.hostname &&
      window.location.hostname !== 'astralink.in' &&
      window.location.hostname !== 'www.astralink.in' &&
      window.location.hostname !== 'admin.astralink.in' &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1');
  const resolvedBase = useLiveOriginFallback
    ? resolveDefaultVerificationBaseUrl()
    : trimmedBase;
  const cleanBase = resolvedBase.replace(/\/+$/, '');
  const cleanId = (certificateId || 'AST-CERT-PREVIEW')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  return `${cleanBase}/${encodeURIComponent(cleanId || 'AST-CERT-PREVIEW')}`;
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

export function resolveBestAuthorNameForCertificate(params: {
  author?: Pick<Author, 'name' | 'penName'> | null;
  fallbackAuthorName?: string;
}): string {
  const pen = params.author?.penName?.trim();
  if (pen) return pen;
  const legal = params.author?.name?.trim();
  if (legal) return legal;
  return (params.fallbackAuthorName || '').trim();
}

export function generateDeterministicCertificateId(projectId: string, year?: string): string {
  const cleanYear =
    year || String(new Date(Date.now() + 330 * 60 * 1000).getUTCFullYear());
  const alnum = (projectId || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const suffix = alnum.slice(-6) || '0001';
  return `AST-CERT-${cleanYear}-${suffix}`;
}

export function createInitialBookCertificateDraft(params: {
  project: Project;
  author?: Author | null;
  fallbackAuthorName?: string;
  isbnRecords?: Record<string, EditionIsbnRecord>;
  master: CertificateMasterSettings;
  existing?: BookCertificateRecord | null;
}): BookCertificateRecord {
  const { project, author, fallbackAuthorName, isbnRecords, master, existing } = params;
  const resolvedAuthorName = resolveBestAuthorNameForCertificate({
    author,
    fallbackAuthorName,
  });
  const resolvedIsbn = extractPrimaryProjectIsbn(project, isbnRecords);

  if (existing) {
    return {
      ...existing,
      certificateId:
        existing.certificateId?.trim() || generateDeterministicCertificateId(project.id),
      authorDisplayName: existing.authorDisplayName?.trim() || resolvedAuthorName,
      bookDisplayTitle: existing.bookDisplayTitle?.trim() || (project.title || '').trim(),
      isbn: existing.isbn?.trim() || resolvedIsbn,
    };
  }

  const year = String(new Date(Date.now() + 330 * 60 * 1000).getUTCFullYear());
  return {
    certificateId: generateDeterministicCertificateId(project.id, year),
    projectId: project.id,
    authorId: project.authorId,
    status: 'draft',
    authorDisplayName: resolvedAuthorName,
    bookDisplayTitle: (project.title || '').trim(),
    isbn: resolvedIsbn,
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
