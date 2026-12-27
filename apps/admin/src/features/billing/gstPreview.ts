// GSTIN checksum adapted from DiceCodes, Free GST Billing Software, MIT.
// Source: https://github.com/IamRamgarhia/Free-GST-Billing-Software/blob/a244b55c41ea10694eb2be5de3ce285100246865/src/utils.js
// Full license: third-party/free-gst-billing-LICENSE.txt
const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const gstinChecksumOk = (value: unknown) => {
  const gstin = String(value || '').trim().toUpperCase();
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z][A-Z][0-9A-Z]$/.test(gstin)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const product = GSTIN_CHARS.indexOf(gstin[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36] === gstin[14];
};

// Arithmetic preview only. No tax classification, filing or invoice issuance.
// Amounts are integer paise; rate is hundredths of one percent.
export function estimateGst(amountPaise:number, rateBps:number, mode:'exclusive'|'inclusive', supply:'intra'|'inter') {
 if(!Number.isSafeInteger(amountPaise)||amountPaise<0||amountPaise>100_000_000_000) throw Error('Enter a valid amount.');
 if(!Number.isInteger(rateBps)||rateBps<0||rateBps>10000) throw Error('Enter a rate between 0 and 100%.');
 if(mode!=='exclusive'&&mode!=='inclusive') throw Error('Select tax mode.');
 if(supply!=='intra'&&supply!=='inter') throw Error('Select supply type.');
 const tax=Math.round(amountPaise*rateBps/(mode==='inclusive'?10000+rateBps:10000));
 const taxable=mode==='inclusive'?amountPaise-tax:amountPaise;
 const cgst=supply==='intra'?Math.ceil(tax/2):0;
 const sgst=supply==='intra'?tax-cgst:0;
 const igst=supply==='inter'?tax:0;
 return {taxable,cgst,sgst,igst,tax,total:taxable+tax};
}
