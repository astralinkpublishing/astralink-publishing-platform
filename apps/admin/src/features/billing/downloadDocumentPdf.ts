import {isVectorSafe,renderVectorDocument} from './vectorDocumentPdf';
import type {PdfDocument} from './pdfDocumentModel';
// Render local, invented documents only. Canvas preserves browser-script glyphs (e.g. Hindi).
// Raster PDF intentionally avoids unembedded fonts. No external service or network fetch.
export async function downloadDocumentPdf(data:PdfDocument){
 const {jsPDF}=await import('jspdf');
 const pdf=new jsPDF({orientation:'portrait',unit:'mm',format:'a4',compress:true});
 const logo=new Image();logo.src='/brand/astralink-horizontal.svg';await logo.decode();
 if(isVectorSafe(data)){renderVectorDocument(pdf,data,logo);return}
 const W=1240,H=1754,M=88,R=W-M;let page=0,y=0;
 let canvas:HTMLCanvasElement,ctx:CanvasRenderingContext2D;
 const font=(size:number,bold=false)=>{ctx.font=(bold?'600 ':'400 ')+size+'px Arial, "Noto Sans Devanagari", sans-serif';ctx.textBaseline='top'};
 const line=(text:string,x:number,yy:number,size:number,bold=false,color='#172438')=>{font(size,bold);ctx.fillStyle=color;ctx.fillText(text,x,yy)};
 const wrap=(value:string,width:number,size:number,bold=false)=>{font(size,bold);const lines:string[]=[];for(const paragraph of value.split(/\r?\n/)){let current='';for(const item of new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(paragraph)){const g=item.segment;if(current&&ctx.measureText(current+g).width>width){lines.push(current);current=''}current+=g}lines.push(current)}return lines};
 function rule(yy:number,color='#dce2eb'){ctx.fillStyle=color;ctx.fillRect(M,yy,R-M,2)}
 function start(){
  canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;const c=canvas.getContext('2d');if(!c)throw Error('PDF canvas unavailable.');ctx=c;ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,H);ctx.fillStyle='#0A2A66';ctx.fillRect(0,0,W,13);
  const logoWidth=data.compact?300:390;ctx.drawImage(logo,M,64,logoWidth,logoWidth*logo.naturalHeight/logo.naturalWidth);
  line(data.title.toUpperCase(),M,188,38,true,'#0A2A66');line(data.id,M,240,27,false,'#53647C');
  ctx.fillStyle='#fff4ec';ctx.fillRect(M,294,R-M,58);line('DEMO — NOT AN OFFICIAL FINANCIAL DOCUMENT',M+20,309,25,true,'#8a4928');y=396;
 }
 function finish(){
  rule(H-118);line('Astralink Publishing · Internal design review only',M,H-92,22,false,'#53647C');line('Page '+(page+1),R-100,H-92,22,false,'#53647C');
  if(page>0)pdf.addPage('a4','portrait');pdf.addImage(canvas.toDataURL('image/jpeg',0.96),'JPEG',0,0,210,297);page++;
 }
 function ensure(height:number){if(y+height>H-145){finish();start()}}
 function row(label:string,value:string,emphasis=false){
  const gap=data.compact?15:24, size=29,labelWidth=350,valueX=M+385,valueWidth=R-valueX;const ls=wrap(label,labelWidth,24,true),vs=wrap(value,valueWidth,size,emphasis);
  const n=Math.max(ls.length,vs.length);
  // Bound each chunk so long descriptions/history paginate without clipping.
  let offset=0;while(offset<n){const chunk=Math.min(n-offset,20);const height=chunk*40+gap;ensure(height+12);if(emphasis){ctx.fillStyle='#edf2fa';ctx.fillRect(M-10,y-8,R-M+20,height+8)}
   for(let k=0;k<chunk;k++){if(ls[offset+k]!==undefined)line(ls[offset+k],M,y+k*40,24,true,'#53647C');if(vs[offset+k]!==undefined)line(vs[offset+k],valueX,y+k*40,size,emphasis,emphasis?'#0A2A66':'#172438')}
   y+=height;rule(y-8);offset+=chunk;
  }
 }
 start();row('Prepared for',data.author);row('Book / project',data.book);row('Document date',data.date);for(const r of data.rows)row(r.label,r.value);y+=16;row(data.total.label,data.total.value,true);
 for(const note of data.notes){for(const l of wrap(note,R-M,23)){ensure(35);line(l,M,y,23,false,'#53647C');y+=34}y+=10}
 finish();pdf.setProperties({title:'DEMO - '+data.title+' '+data.id,author:'Astralink Publishing',subject:'Synthetic document - not official'});pdf.save('astralink-demo-'+data.id.replace(/[^A-Za-z0-9_-]/g,'-')+'.pdf');
}
