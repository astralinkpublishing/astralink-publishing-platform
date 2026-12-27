export type PublisherSnapshot={revision:number;name:'Astralink Publishing';state:'08 - Rajasthan';address:string;displayBank:boolean;displaySignature:boolean};
export type PublisherProfileState={current:PublisherSnapshot;history:{at:string;previous:PublisherSnapshot;next:PublisherSnapshot}[]};
export function createPublisherProfile():PublisherProfileState{return {current:{revision:1,name:'Astralink Publishing',state:'08 - Rajasthan',address:'Sample address - not a registered office',displayBank:false,displaySignature:false},history:[]}}
export function savePublisherProfile(s:PublisherProfileState,input:{address:string;displayBank:boolean;displaySignature:boolean},at:string):PublisherProfileState{
 if(!Number.isFinite(Date.parse(at))||!['Sample address - not a registered office','Address withheld in demo'].includes(input.address)||typeof input.displayBank!=='boolean'||typeof input.displaySignature!=='boolean')throw Error('Select a valid sample profile. Actual publisher information is not accepted.');
 const next={...s.current,...input,revision:s.current.revision+1};
 return {current:next,history:[...s.history,{at,previous:s.current,next}]};
}
