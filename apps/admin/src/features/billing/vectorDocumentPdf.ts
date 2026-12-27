import type {jsPDF} from 'jspdf';
import type {PdfDocument} from './pdfDocumentModel';
export function printable(s:string){return s.replace(/[–—]/g,'-').replace(/·/g,' | ').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/₹/g,'INR ').replace(/×/g,'x')}
export function isVectorSafe(d:PdfDocument){return [d.title,d.id,d.author,d.book,d.date,...d.rows.flatMap(r=>[r.label,r.value]),...d.notes,d.total.label,d.total.value,...(d.items??[]).flatMap(i=>Object.values(i))].every(s=>/^[\x20-\x7e\r\n\t]*$/.test(printable(s)))}
export function renderVectorDocument(pdf:jsPDF,d:PdfDocument,logo:HTMLImageElement){
 const navy='#0A2A66',copper='#CE6C2F',slate='#53647C',dark='#172438',left=14,right=196,bottom=274;let y=0,page=0;
 const logoCanvas=document.createElement('canvas');logoCanvas.width=600;logoCanvas.height=Math.round(600*logo.naturalHeight/logo.naturalWidth);const ctx=logoCanvas.getContext('2d');if(!ctx)throw Error('Logo rendering unavailable');ctx.drawImage(logo,0,0,logoCanvas.width,logoCanvas.height);const image=logoCanvas.toDataURL('image/png');
 function txt(s:string,x:number,yy:number,size=10,bold=false,color=dark,align:'left'|'right'='left'){pdf.setFont('helvetica',bold?'bold':'normal');pdf.setFontSize(size);pdf.setTextColor(color);pdf.text(printable(s),x,yy,{align})}
 function wrap(s:string,w:number,size=10,bold=false):string[]{pdf.setFont('helvetica',bold?'bold':'normal');pdf.setFontSize(size);return pdf.splitTextToSize(printable(s),w) as string[]}
 function line(yy:number,color='#dce2eb'){pdf.setDrawColor(color);pdf.setLineWidth(.25);pdf.line(left,yy,right,yy)}
 function start(){if(page>0)pdf.addPage();page++;pdf.setFillColor(navy);pdf.rect(0,0,210,2.4,'F');pdf.addImage(image,'PNG',left,10,60,60*logoCanvas.height/logoCanvas.width);txt(d.title.toUpperCase(),right,16,14,true,navy,'right');txt(d.id,right,23,9,false,slate,'right');pdf.setFillColor('#fff4ec');pdf.rect(left,32,right-left,9,'F');txt('DEMO - NOT AN OFFICIAL FINANCIAL DOCUMENT',left+3,38,9,true,'#8a4928');y=49;}
 function finish(){line(281);txt('Astralink Publishing | Internal design review only',left,287,8,false,slate);txt('Page '+page,right,287,8,false,slate,'right')}
 function ensure(h:number){if(y+h>bottom){finish();start()}}
 function row(label:string,value:string,emphasis=false){const ls=wrap(label,50,9,true),vs=wrap(value,124,10,emphasis);let offset=0,n=Math.max(ls.length,vs.length);while(offset<n){let count=Math.min(n-offset,36),h=count*4.5+5;ensure(h);if(emphasis){pdf.setFillColor('#edf2fa');pdf.rect(left,y-3,right-left,h,'F')}for(let i=0;i<count;i++){if(ls[offset+i]!==undefined)txt(ls[offset+i],left+2,y+i*4.5,9,true,slate);if(vs[offset+i]!==undefined)txt(vs[offset+i],left+57,y+i*4.5,10,emphasis,emphasis?navy:dark)}y+=h;line(y-2);offset+=count}}
 const columns=[{x:14,w:58,label:'ITEM / CODE'},{x:72,w:13,label:'QTY'},{x:85,w:26,label:'UNIT PRICE'},{x:111,w:27,label:'DISCOUNT'},{x:138,w:17,label:'GST %'},{x:155,w:41,label:'TOTAL'}];
 function tableHead(){ensure(11);pdf.setFillColor(navy);pdf.rect(left,y-4,right-left,8,'F');columns.forEach(c=>txt(c.label,c.x+2,y+1,7,true,'#ffffff'));y+=9}
 start();row('Prepared for',d.author);row('Book / project',d.book);row('Document date',d.date);
 if(d.items?.length){tableHead();for(const item of d.items){const cells=[item.description+'\n'+item.code,item.quantity,item.unit,item.discount,item.tax,item.total].map((s,i)=>wrap(s,columns[i].w-4,8));const n=Math.max(...cells.map(c=>c.length));let offset=0;while(offset<n){const count=Math.min(n-offset,42),h=count*4+5;if(y+h>bottom){finish();start();tableHead()}for(let col=0;col<cells.length;col++)for(let k=0;k<count;k++)if(cells[col][offset+k]!==undefined)txt(cells[col][offset+k],columns[col].x+2,y+k*4,8,col===5,col===5?navy:dark);y+=h;line(y-2);offset+=count}}y+=4}
 for(const r of d.rows){if(d.items?.length&&r.kind==='item')continue;row(r.label,r.value)}y+=4;row(d.total.label,d.total.value,true);
 for(const note of d.notes){for(const l of wrap(note,right-left,8)){ensure(5);txt(l,left,y,8,false,slate);y+=4.5}y+=2}finish();
 pdf.setProperties({title:'DEMO - '+printable(d.title)+' '+d.id,author:'Astralink Publishing',subject:'Synthetic document - not official'});pdf.save('astralink-demo-'+d.id.replace(/[^A-Za-z0-9_-]/g,'-')+'.pdf');
}
