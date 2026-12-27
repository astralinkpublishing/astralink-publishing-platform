// In-memory Firestore boundary for workspaceStore. No Firebase app or credentials.
export const db = new Map<string,Record<string,unknown>>();
export const OperationType = {GET:'get',LIST:'list',WRITE:'write'};
export function handleFirestoreError(error:unknown):never {throw error;}
export const serverTimestamp = ()=>'server-time';
export const collection = (_:unknown,path:string)=>path;
export const doc = (_:unknown,path:string,id:string)=>path+'/'+id;
export const query = (path:string)=>path;
export const limit = Number;
export const startAfter = () => {throw Error('Unexpected pagination');};
export const getDocFromServer = async (path:string)=>({
  exists:()=>db.has(path), data:()=>structuredClone(db.get(path)),
});
export const getDocsFromServer = async (path:string)=>{
  const docs = [...db].filter(([key])=>key.startsWith(path+'/')).map(([key,data])=>({
    id:key.split('/')[1], data:()=>structuredClone(data),
  }));
  return {docs,size:docs.length};
};
export function writeBatch(){
  const writes = new Map<string,Record<string,unknown>>();
  return {
    set(path:string,data:Record<string,unknown>){writes.set(path,data);},
    update(path:string,data:Record<string,unknown>){
      if(!db.has(path)) throw Error('Missing document');
      writes.set(path,{...db.get(path),...data});
    },
    async commit(){for(const [key,data] of writes)db.set(key,structuredClone(data));},
  };
}
export const DEFAULT_AGREEMENT_SETTINGS = {
  publisherName:'Test Press',publisherTagline:'Default tagline',signatoryName:'Test',
  signatoryDesignation:'Default role',adminSignatureDataUrl:'Default signature',
  defaultTermsSections:[{id:'one',heading:'Test',body:'First'}],defaultTermsVersion:1,
};
function unused():never {throw Error('Unexpected call in workspace test');}
export {unused as getDoc,unused as runTransaction,unused as createDemoCrm,unused as createDemoProjects,
  unused as createStarterDemoAgreements,unused as createDemoBilling,unused as createProductMaster,
  unused as createPublisherProfile,unused as createDemoRoyalties,unused as createDemoSupport};
