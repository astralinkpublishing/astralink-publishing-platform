import {
  AUTHOR_MAX_UPLOAD_BYTES,
  COVER_REFERENCE_FORMATS,
  MANUSCRIPT_FORMATS,
  PROFILE_PHOTO_FORMATS,
} from './types.ts';
import type {
  CoverReferenceFormat,
  ManuscriptFormat,
  ProfilePhotoFormat,
} from './types.ts';

export type UploadCategory = 'manuscript' | 'profile_photo' | 'cover_reference';

export interface FileValidationResult {
  valid: boolean;
  error: string | null;
  requiresExternalLink: boolean;
  normalizedExtension: string | null;
}

export interface ExternalLinkValidationResult {
  valid: boolean;
  error: string | null;
  normalizedUrl: string | null;
  provider: string | null;
}

export function extractFileExtension(fileName: string): string {
  const clean = fileName.trim();
  const lastDot = clean.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === clean.length - 1) return '';
  return clean.slice(lastDot + 1).toLowerCase();
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return 'External link';
  }
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${(bytes / 1_000_000).toFixed(2)} MB`;
}

export function sanitizeFileName(fileName: string): string {
  const trimmed = fileName.trim();
  if (!trimmed || trimmed.length > 140 || /[\\/]/.test(trimmed)) {
    throw new Error('Enter a valid file name without folder slashes (max 140 characters).');
  }
  return trimmed;
}

export function validateAuthorUploadFile(
  fileName: string,
  sizeBytes: number,
  category: UploadCategory,
): FileValidationResult {
  const cleanName = fileName.trim();
  if (!cleanName || cleanName.length > 140 || /[\\/]/.test(cleanName)) {
    return {
      valid: false,
      error: 'Enter a valid file name without path separators.',
      requiresExternalLink: false,
      normalizedExtension: null,
    };
  }

  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return {
      valid: false,
      error: 'File appears empty or has an invalid byte size.',
      requiresExternalLink: false,
      normalizedExtension: null,
    };
  }

  const ext = extractFileExtension(cleanName);
  const allowedByCategory: Record<UploadCategory, readonly string[]> = {
    manuscript: MANUSCRIPT_FORMATS,
    profile_photo: PROFILE_PHOTO_FORMATS,
    cover_reference: COVER_REFERENCE_FORMATS,
  };

  const allowed = allowedByCategory[category];
  if (!ext || !allowed.includes(ext)) {
    const labelMap: Record<UploadCategory, string> = {
      manuscript: 'DOCX / Word, PDF, or TXT',
      profile_photo: 'JPG, PNG, WebP, or AVIF',
      cover_reference: 'JPG, PNG, WebP, AVIF, or PDF',
    };
    return {
      valid: false,
      error: `Unsupported format ".${ext || 'unknown'}". Accepted formats: ${labelMap[category]}.`,
      requiresExternalLink: false,
      normalizedExtension: ext || null,
    };
  }

  // Exact 20 MB = 20,000,000 bytes limit (never overridden by frontend)
  if (sizeBytes > AUTHOR_MAX_UPLOAD_BYTES) {
    const suggestion =
      category === 'profile_photo'
        ? 'Please resize or compress the image to 20 MB (20,000,000 bytes) or less.'
        : 'Files larger than 20 MB (20,000,000 bytes) must be submitted using an External HTTPS link (such as Google Drive, Dropbox, or OneDrive).';
    return {
      valid: false,
      error: `File size (${formatFileSize(sizeBytes)}) exceeds the maximum direct upload limit of 20 MB (20,000,000 bytes). ${suggestion}`,
      requiresExternalLink: category !== 'profile_photo',
      normalizedExtension: ext,
    };
  }

  return {
    valid: true,
    error: null,
    requiresExternalLink: false,
    normalizedExtension: ext,
  };
}

export function detectLinkProvider(hostname: string): string {
  const host = hostname.toLowerCase();
  if (host === 'drive.google.com' || host.endsWith('.drive.google.com') || host === 'docs.google.com') {
    return 'Google Drive';
  }
  if (host === 'dropbox.com' || host.endsWith('.dropbox.com') || host === 'dl.dropboxusercontent.com') {
    return 'Dropbox';
  }
  if (
    host === '1drv.ms' ||
    host === 'onedrive.live.com' ||
    host.endsWith('.sharepoint.com')
  ) {
    return 'OneDrive / SharePoint';
  }
  if (host === 'box.com' || host.endsWith('.box.com')) {
    return 'Box';
  }
  if (host === 'wetransfer.com' || host === 'we.tl') {
    return 'WeTransfer';
  }
  return 'External HTTPS link';
}

/**
 * Validates external HTTPS link submissions without ever fetching or downloading remote content.
 */
export function validateExternalHttpsLink(rawUrl: string): ExternalLinkValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: 'Enter an external HTTPS sharing link.',
      normalizedUrl: null,
      provider: null,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: 'Enter a valid URL starting with https://.',
      normalizedUrl: null,
      provider: null,
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'Only secure HTTPS links are allowed for external submissions.',
      normalizedUrl: null,
      provider: null,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      error: 'External links must not include embedded credentials.',
      normalizedUrl: null,
      provider: null,
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local')
  ) {
    return {
      valid: false,
      error: 'Use a publicly reachable HTTPS file-sharing URL rather than a local host.',
      normalizedUrl: null,
      provider: null,
    };
  }

  return {
    valid: true,
    error: null,
    normalizedUrl: parsed.toString(),
    provider: detectLinkProvider(host),
  };
}

export function isManuscriptFormat(value: string): value is ManuscriptFormat {
  return (MANUSCRIPT_FORMATS as readonly string[]).includes(value.toLowerCase());
}

export function isProfilePhotoFormat(value: string): value is ProfilePhotoFormat {
  return (PROFILE_PHOTO_FORMATS as readonly string[]).includes(value.toLowerCase());
}

export function isCoverReferenceFormat(value: string): value is CoverReferenceFormat {
  return (COVER_REFERENCE_FORMATS as readonly string[]).includes(value.toLowerCase());
}
