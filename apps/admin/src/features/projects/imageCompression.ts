import { MAX_AUTHOR_COVER_REF_BYTES } from './bookProductionModel';

/**
 * Optional browser-side image compression helper for Author cover reference images.
 * Scales down and re-encodes as JPEG/WebP until <= maxBytes (default 200 KB).
 * Never bypasses validation: if the image still exceeds maxBytes, caller validation rejects it.
 */
export async function compressCoverReferenceImage(
  file: File,
  maxBytes = MAX_AUTHOR_COVER_REF_BYTES,
): Promise<File> {
  if (file.size <= maxBytes) return file;
  if (typeof document === 'undefined' || typeof Image === 'undefined') return file;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('Could not read image for compression.'));
      element.src = objectUrl;
    });

    const maxEdgeSteps = [1200, 960, 760, 600, 480];
    const qualitySteps = [0.82, 0.72, 0.62, 0.5, 0.4];

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'cover-reference';

    for (const maxEdge of maxEdgeSteps) {
      const ratio = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const width = Math.max(1, Math.round((img.naturalWidth || 1) * ratio));
      const height = Math.max(1, Math.round((img.naturalHeight || 1) * ratio));
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      for (const quality of qualitySteps) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', quality),
        );
        if (blob && blob.size > 0 && blob.size <= maxBytes) {
          return new File([blob], `${baseName}.jpg`, {
            type: 'image/jpeg',
            lastModified: Date.now(),
          });
        }
      }
    }

    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Unable to read selected file.'));
    reader.readAsDataURL(file);
  });
}
