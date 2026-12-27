/** Shared presentation of existing records, not a tax invoice generator. */
export type PaymentAcknowledgmentPdfRecord = {
  id:string; agreementId:string; kind:'payment_acknowledgment'; isTaxDocument:false;
  amountPaise:number; recordedAt:string; method:string; status:string;
  correction?:{id:string;amountPaise:number;recordedAt:string}|null;
};
export async function downloadPaymentAcknowledgmentPdf(record:PaymentAcknowledgmentPdfRecord,agreementId:string,id:string){
  if(record.id!==id||record.agreementId!==agreementId||record.kind!=='payment_acknowledgment'||record.isTaxDocument!==false)throw Error('Unexpected record');
     const {jsPDF}=await import('jspdf');
     const pdf=new jsPDF();
     pdf.setFontSize(18);pdf.text('Astralink Publishing',18,20);
     pdf.setFontSize(13);pdf.text('Payment acknowledgment',18,31);
     pdf.setFontSize(10);pdf.text('Not a GST invoice, receipt voucher or credit note.',18,40);
     let y=52;
     const add=(label:string,value:string)=>{const lines=pdf.splitTextToSize(label+': '+value,174);pdf.text(lines,18,y);y+=lines.length*6+3;};
     add('Record',record.id);add('Agreement',record.agreementId);add('Recorded at',record.recordedAt);add('Method',record.method);
     add('Original amount', 'INR '+(record.amountPaise/100).toFixed(2));add('Current record status',record.status);
     if(record.correction){add('Correction record',record.correction.id);add('Correction amount','INR '+(record.correction.amountPaise/100).toFixed(2));add('Correction date',record.correction.recordedAt);}
     add('Note','This is a payment ledger acknowledgment, not evidence of an issued tax document. Contact Astralink for the official document.');
     pdf.save('astralink-payment-'+record.id+'.pdf');

}

export type PublishedRoyaltyPdfRow = {bookTitle:string;period:string;channel:string;units:number;amount:number;status:string;paymentDate?:string;utrReference?:string;paperbackQty?:number;ebookQty?:number};
export type RoyaltyPdfFormatting = {money:(paise:number)=>string;period:(period:string)=>string;channel:(channel:string)=>string};
export async function downloadPublishedRoyaltyStatement(author: string, period: string, rows: readonly PublishedRoyaltyPdfRow[], formatting: RoyaltyPdfFormatting) {
  if(!rows.length)throw new Error('No published statements selected.');
  const {jsPDF}=await import('jspdf');
  await document.fonts.ready;
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const canvas = document.createElement('canvas');
  canvas.width = 1240; canvas.height = 1754;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('PDF rendering unavailable.');
  const font = '"Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif';
  const text = (value: string, x: number, y: number, size = 23, bold = false, color = '#0A2A66') => {
    ctx.font = (bold ? '600 ' : '400 ') + size + 'px ' + font;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  };
  let page = 0, y = 0;
  const start = () => {
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, 1240, 1754);
    text('Astralink Publishing', 90, 100, 32, true);
    text('Royalty statement', 90, 160, 42, true);
    text(period, 90, 204, 25);
    text(author, 90, 245, 25);
    text('Published statement records · Not a tax invoice', 90, 285, 20, false, '#53647C');
    y = 350;
  };
  const finish = () => {
    text('Page ' + (page + 1), 90, 1680, 20, false, '#53647C');
    if (page++) pdf.addPage();
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297);
  };
  start();
  for (const row of rows) {
    ctx.font = '600 25px ' + font;
    const words = row.bookTitle.split(/\s+/);
    const lines: string[] = [];
    let line = '';
    for (const word of words) {
      if (line && ctx.measureText(line + ' ' + word).width > 1040) { lines.push(line); line = word; }
      else line = line ? line + ' ' + word : word;
    }
    if (line) lines.push(line);
    const transfer = row.status === 'Paid' ? [
      row.paymentDate, row.utrReference && 'UTR: ' + row.utrReference,
    ].filter(Boolean).join(' · ') : '';
    const transferLines: string[] = [];
    let part = '';
    ctx.font = '400 22px ' + font;
    for (const ch of transfer) {
      if (ctx.measureText(part + ch).width > 1040) { transferLines.push(part); part = ''; }
      part += ch;
    }
    if (part) transferLines.push(part);
    const height = 125 + transferLines.length * 31 + Math.max(1, lines.length) * 31;
    if (y + height > 1600) { finish(); start(); }
    for (const l of lines) { text(l, 90, y, 25, true); y += 31; }
    text(formatting.period(row.period) + ' · ' + formatting.channel(row.channel), 90, y + 8, 23);
    text('Paperback: ' + (row.paperbackQty ?? '—') + ' · eBook: ' + (row.ebookQty ?? '—') + ' · Net copies: ' + row.units, 90, y + 43, 22, false, '#53647C');
    text(formatting.money(row.amount) + ' · ' + row.status, 90, y + 80, 25, true);
    for (const detail of transferLines) {
      text(detail, 90, y + 113, 22, false, '#53647C');
      y += 31;
    }
    y += 125;
  }
  if (y + 100 > 1600) { finish(); start(); }
  text('Total royalty: ' + formatting.money(rows.reduce((sum, row) => sum + row.amount, 0)), 90, y + 30, 30, true);
  finish();
  pdf.save('astralink-royalty-' + period.replace(/[^a-zA-Z0-9-]/g, '-') + '.pdf');
}

