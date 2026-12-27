import {estimateGst} from './gstPreview.ts';
export type SampleKind='services'|'copies';
export function sampleInvoice(kind:SampleKind,rateBps:number,mode:'exclusive'|'inclusive',supply:'intra'|'inter'){
 if(kind!=='services'&&kind!=='copies')throw Error('Unknown sample.');
 const line=kind==='services'?{description:'Sample editorial and design package',quantity:1,unitPaise:500000}:{description:'Sample paperback author copies',quantity:10,unitPaise:25000};
 return {line,...estimateGst(line.quantity*line.unitPaise,rateBps,mode,supply)};
}
