export type SignedAgreementPdf = { name: string; sha256: string; base64: string };

// Both author entry points download the same immutable, revision-specific file.
export async function verifiedAgreementBlob(file: SignedAgreementPdf, id: string, revision: number) {
  const invalid = () => new Error('Could not verify the signed PDF. Refresh the agreement and try again.');
  if (!file || file.name !== id+'-rev'+revision+'.pdf' || typeof file.base64 !== 'string' ||
      file.base64.length > 2_666_668 || !/^[a-f0-9]{64}$/.test(file.sha256)) throw invalid();
  let raw: string;
  try { raw = atob(file.base64); } catch { throw invalid(); }
  if (!raw.startsWith('%PDF-') || raw.length < 100 || raw.length > 2_000_000) throw invalid();
  const bytes = Uint8Array.from(raw, char => char.charCodeAt(0));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(digest, byte => byte.toString(16).padStart(2,'0')).join('') !== file.sha256) throw invalid();
  return new Blob([bytes], {type:'application/pdf'});
}

export async function saveSignedAgreement(file: SignedAgreementPdf, id: string, revision: number) {
  const url = URL.createObjectURL(await verifiedAgreementBlob(file,id,revision));
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
