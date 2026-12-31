import {
  assertAuthenticatedHolder,
  assertAuthorized,
  BackendHttpError,
} from '../foundation/auth.mjs';
import { buildAuthorEmailKeyPath } from '../crm/repository.mjs';
import { documentId } from '../submissions/access.mjs';

const SETTINGS_PATH = 'certificate_settings/default';
const CERTIFICATES_COLLECTION = 'publishing_certificates';
const VERIFICATIONS_COLLECTION = 'certificate_verifications';

const str = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const ALLOWED_TEMPLATES = new Set([
  'vertical_sovereign_charter',
  'vertical_university_convocation',
  'vertical_heritage_laureate',
  'horizontal_imperial_diploma',
  'horizontal_presidential_guild',
]);

const ALLOWED_FONT_SUITES = new Set([
  'oxford_diploma',
  'roman_chancery',
  'cambridge_script',
  'modern_laureate',
]);

const ALLOWED_DENSITIES = new Set(['compact', 'balanced', 'grand']);

const clampScale = (v, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(135, Math.max(80, Math.round(n)));
};

function sanitizeMasterSettings(input = {}, actorUid = '') {
  const allowedPlacements = new Set([
    'vertical_bottom_center',
    'horizontal_top_crest',
    'horizontal_bottom_center',
    'none',
  ]);
  const logoPlacement = allowedPlacements.has(input.logoPlacement)
    ? input.logoPlacement
    : 'vertical_bottom_center';

  const templateId = ALLOWED_TEMPLATES.has(input.templateId)
    ? input.templateId
    : 'vertical_sovereign_charter';
  const fontSuiteId = ALLOWED_FONT_SUITES.has(input.fontSuiteId)
    ? input.fontSuiteId
    : 'oxford_diploma';
  const contentDensity = ALLOWED_DENSITIES.has(input.contentDensity)
    ? input.contentDensity
    : 'balanced';

  return {
    templateId,
    fontSuiteId,
    headingScalePct: clampScale(input.headingScalePct, 100),
    authorNameScalePct: clampScale(input.authorNameScalePct, 108),
    bookTitleScalePct: clampScale(input.bookTitleScalePct, 104),
    bodyScalePct: clampScale(input.bodyScalePct, 102),
    contentDensity,
    verticalLogoDataUrl: str(input.verticalLogoDataUrl, 420000),
    horizontalLogoDataUrl: str(input.horizontalLogoDataUrl, 420000),
    logoPlacement,
    heading: str(input.heading, 120),
    conferredPrefix: str(input.conferredPrefix, 120),
    workPrefix: str(input.workPrefix, 120),
    defaultCitationBody: str(input.defaultCitationBody, 1200),
    showQrCode: input.showQrCode !== false,
    verificationBaseUrl: str(input.verificationBaseUrl || 'https://astralink.in/verify', 200),
    signatoryName: str(input.signatoryName, 120),
    signatoryDesignation: str(input.signatoryDesignation, 120),
    signatureDataUrl: str(input.signatureDataUrl, 420000),
    publisherName: str(input.publisherName, 140),
    publisherTagline: str(input.publisherTagline, 180),
    publisherAddress: str(input.publisherAddress, 320),
    publisherEmail: str(input.publisherEmail, 140),
    publisherWebsite: str(input.publisherWebsite, 140),
    updatedAt: new Date().toISOString(),
    updatedByUid: actorUid,
  };
}

/**
 * @param {{
 *   db: any;
 *   clock?: () => Date | string;
 * }} options
 */
export function createCertificateService({ db, clock = () => new Date() }) {
  const nowIso = () => {
    const val = clock();
    return (val instanceof Date ? val : new Date(val)).toISOString();
  };

  return {
    async getMasterSettings(actor) {
      assertAuthenticatedHolder(actor);
      const snap = await db.getDoc(SETTINGS_PATH);
      return { settings: snap.exists ? snap.data() : null };
    },

    async saveMasterSettings(actor, input) {
      assertAuthorized(actor, 'publishing_request:review');
      const settings = sanitizeMasterSettings(input, actor.uid);
      await db.runTransaction(async (tx) => {
        tx.set(SETTINGS_PATH, settings);
      });
      return { settings };
    },

    async listStaffCertificates(actor) {
      assertAuthorized(actor, 'publishing_request:read_all');
      const items = [];
      let after = null;
      for (let page = 0; page < 10; page += 1) {
        const batch = await db.query(CERTIFICATES_COLLECTION, {
          filters: {},
          sort: '__name__',
          direction: 'asc',
          limit: 51,
          after,
        });
        items.push(...batch.slice(0, 50));
        if (batch.length <= 50) break;
        after = [documentId(batch[49].id)];
      }
      return { items };
    },

    async saveBookCertificate(actor, projectIdRaw, input = {}) {
      assertAuthorized(actor, 'publishing_request:review');
      const projectId = documentId(projectIdRaw);
      const at = nowIso();

      return db.runTransaction(async (tx) => {
        const [projSnap, existingSnap, prodSnap, settingsSnap] = await Promise.all([
          tx.get(`projects/${projectId}`),
          tx.get(`${CERTIFICATES_COLLECTION}/${projectId}`),
          tx.get(`book_production/${projectId}`),
          tx.get(SETTINGS_PATH),
        ]);

        if (!projSnap.exists) {
          throw new BackendHttpError(404, 'PROJECT_NOT_FOUND', 'Book project not found.');
        }
        const project = projSnap.data();
        const prev = existingSnap.exists ? existingSnap.data() : null;
        const prod = prodSnap.exists ? prodSnap.data() : null;
        const master = settingsSnap.exists ? settingsSnap.data() : {};

        let authorDisplayName = str(input.authorDisplayName, 140);
        if (!authorDisplayName && project?.authorId) {
          const aid = documentId(project.authorId);
          const [crmAuthorSnap, legacyAuthorSnap] = await Promise.all([
            tx.get(`crm_authors/${aid}`),
            tx.get(`authors/${aid}`),
          ]);
          const crmA = crmAuthorSnap.exists ? crmAuthorSnap.data() : null;
          const legA = legacyAuthorSnap.exists ? legacyAuthorSnap.data() : null;
          authorDisplayName = str(
            crmA?.penName || legA?.penName || crmA?.name || legA?.name || '',
            140,
          );
        }

        const bookDisplayTitle = str(input.bookDisplayTitle || project?.title, 200);
        if (!authorDisplayName || !bookDisplayTitle) {
          throw new BackendHttpError(
            400,
            'CERTIFICATE_FIELDS_REQUIRED',
            'Author name and book title are required.',
          );
        }

        const rawCertId = str(input.certificateId, 48).toUpperCase().replace(/[^A-Z0-9-]/g, '');
        const year = at.slice(0, 4);
        const fallbackId = `AST-CERT-${year}-${projectId.replace(/[^A-Za-z0-9]/g, '').slice(-6).toUpperCase() || '0001'}`;
        const certificateId = rawCertId.length >= 6 ? rawCertId : fallbackId;
        const status = ['draft', 'issued', 'revoked'].includes(input.status)
          ? input.status
          : 'draft';

        if (prev?.certificateId && prev.certificateId !== certificateId) {
          tx.set(`${VERIFICATIONS_COLLECTION}/${documentId(prev.certificateId)}`, {
            certificateId: prev.certificateId,
            active: false,
            updatedAt: at,
          });
        }

        const record = {
          id: projectId,
          certificateId,
          projectId,
          authorId: project.authorId,
          status,
          authorDisplayName,
          bookDisplayTitle,
          isbn: str(input.isbn, 40),
          editionLabel: str(input.editionLabel, 60),
          formatLabel: str(input.formatLabel, 80),
          publicationYear: str(input.publicationYear, 20),
          ...(ALLOWED_TEMPLATES.has(input.templateIdOverride)
            ? { templateIdOverride: input.templateIdOverride }
            : {}),
          ...(ALLOWED_FONT_SUITES.has(input.fontSuiteIdOverride)
            ? { fontSuiteIdOverride: input.fontSuiteIdOverride }
            : {}),
          ...(Number.isFinite(Number(input.headingScaleOverride))
            ? { headingScaleOverride: clampScale(input.headingScaleOverride, 100) }
            : {}),
          ...(Number.isFinite(Number(input.authorNameScaleOverride))
            ? { authorNameScaleOverride: clampScale(input.authorNameScaleOverride, 108) }
            : {}),
          ...(Number.isFinite(Number(input.bookTitleScaleOverride))
            ? { bookTitleScaleOverride: clampScale(input.bookTitleScaleOverride, 104) }
            : {}),
          ...(Number.isFinite(Number(input.bodyScaleOverride))
            ? { bodyScaleOverride: clampScale(input.bodyScaleOverride, 102) }
            : {}),
          ...(input.headingOverride ? { headingOverride: str(input.headingOverride, 120) } : {}),
          ...(input.conferredPrefixOverride
            ? { conferredPrefixOverride: str(input.conferredPrefixOverride, 120) }
            : {}),
          ...(input.workPrefixOverride
            ? { workPrefixOverride: str(input.workPrefixOverride, 120) }
            : {}),
          citationBody: str(input.citationBody, 1200),
          ...(typeof input.showQrOverride === 'boolean'
            ? { showQrOverride: input.showQrOverride }
            : {}),
          ...(input.customPdfDataUrl
            ? {
                customPdfDataUrl: str(input.customPdfDataUrl, 2200000),
                customPdfFileName: str(input.customPdfFileName || 'Certificate.pdf', 140),
              }
            : {}),
          issuedAt: status === 'issued' ? prev?.issuedAt || at : prev?.issuedAt || null,
          updatedAt: at,
          updatedByUid: actor.uid,
        };

        const storeLinks = Object.values(prod?.publishing?.platformLinks ?? {})
          .filter((l) => l && l.status === 'live' && typeof l.url === 'string' && l.url.trim())
          .map((l) => ({
            platform: str(l.platform, 40),
            label: str(l.label || l.platform, 60),
            url: str(l.url, 400),
          }));

        tx.set(`${CERTIFICATES_COLLECTION}/${projectId}`, record);
        tx.set(`${VERIFICATIONS_COLLECTION}/${documentId(certificateId)}`, {
          certificateId,
          projectId,
          active: status === 'issued',
          bookTitle: bookDisplayTitle,
          authorName: authorDisplayName,
          isbn: record.isbn,
          edition: record.editionLabel,
          format: record.formatLabel,
          publicationYear: record.publicationYear,
          issuedAt: record.issuedAt,
          publisherName: str(master.publisherName || 'Astralink Publishing', 140),
          publisherWebsite: str(master.publisherWebsite || 'www.astralink.in', 140),
          storeLinks,
          updatedAt: at,
        });

        return { certificate: record };
      });
    },

    async listAuthorCertificates(actor) {
      assertAuthenticatedHolder(actor);
      const uid = documentId(actor.uid);
      const cleanEmail = typeof actor.email === 'string' ? actor.email.trim().toLowerCase() : '';
      const [accSnap, linkSnap, emailSnap, settingsSnap] = await Promise.all([
        db.getDoc(`author_accounts/${uid}`),
        db.getDoc(`author_uid_links/${uid}`),
        cleanEmail ? db.getDoc(buildAuthorEmailKeyPath(cleanEmail)) : Promise.resolve(null),
        db.getDoc(SETTINGS_PATH),
      ]);

      const authorIds = Array.from(
        new Set(
          [
            accSnap?.exists ? accSnap.data()?.authorId : null,
            linkSnap?.exists ? linkSnap.data()?.authorId : null,
            emailSnap?.exists ? emailSnap.data()?.authorId : null,
            actor.authorId,
          ].filter(Boolean),
        ),
      );
      if (authorIds.length === 0) return { items: [], masterSettings: null };

      const items = [];
      for (const authorId of authorIds) {
        const rows = await db.query(CERTIFICATES_COLLECTION, {
          filters: { authorId },
          sort: '__name__',
          direction: 'asc',
          limit: 50,
        });
        for (const row of rows) {
          if (row.status === 'issued') items.push(row);
        }
      }
      return {
        items,
        masterSettings: settingsSnap?.exists ? settingsSnap.data() : null,
      };
    },

    async verifyPublicCertificate(certificateIdRaw) {
      const certId = str(certificateIdRaw, 48).toUpperCase().replace(/[^A-Z0-9-]/g, '');
      if (!certId || certId.length < 5) {
        throw new BackendHttpError(404, 'CERTIFICATE_NOT_FOUND', 'Certificate record not found.');
      }
      const snap = await db.getDoc(`${VERIFICATIONS_COLLECTION}/${documentId(certId)}`);
      if (!snap.exists || snap.data()?.active !== true) {
        throw new BackendHttpError(
          404,
          'CERTIFICATE_NOT_FOUND',
          'No active certificate matched this verification ID.',
        );
      }
      const d = snap.data();
      return {
        verified: true,
        certificateId: d.certificateId,
        bookTitle: d.bookTitle,
        authorName: d.authorName,
        isbn: d.isbn || undefined,
        edition: d.edition || undefined,
        format: d.format || undefined,
        publicationYear: d.publicationYear || undefined,
        issuedAt: d.issuedAt || undefined,
        publisherName: d.publisherName || 'Astralink Publishing',
        publisherWebsite: d.publisherWebsite || 'www.astralink.in',
        storeLinks: Array.isArray(d.storeLinks) ? d.storeLinks : [],
      };
    },
  };
}
