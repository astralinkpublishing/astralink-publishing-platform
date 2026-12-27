// The authenticated download endpoint deliberately serves octet-stream.
// Keep the original bytes and grant intact. Only type a PDF for local display.
export async function previewBlob(blob: Blob): Promise<Blob> {
  if (blob.type && blob.type !== 'application/octet-stream') return blob;
  if (await blob.slice(0, 5).text() !== '%PDF-') return blob;
  return blob.slice(0, blob.size, 'application/pdf');
}

export function isPdfCover(name?: string | null) {
  return /\.pdf$/i.test(name?.trim() ?? '');
}
