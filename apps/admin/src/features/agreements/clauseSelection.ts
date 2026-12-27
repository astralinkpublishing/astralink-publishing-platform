/** Exact UTF-16 offsets into the approved plain-text document. Never invent clause IDs. */
export function agreementClauseOptions(text:string){
 const rows:{start:number;end:number;text:string}[]=[];
 let start=0;
 for(const line of text.split('\n')){
   const end=start+line.length;
   if(line.trim()&&line.length<=2000)rows.push({start,end,text:line});
   start=end+1;
 }
 return rows;
}
