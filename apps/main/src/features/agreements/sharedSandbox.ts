export function sharedSandbox(f: {projectId?:string;firestoreDatabaseId?:string;storageBucket?:string;messagingSenderId?:string;authDomain?:string} | null, repository:string, production:string | undefined) {
  const project = 'spartan-monument-v7cdj';
  return repository===project && production===project && f?.projectId===project &&
    f.firestoreDatabaseId==='astralink-sandbox' && f.storageBucket===project+'-sandbox' &&
    f.messagingSenderId==='709922153883' && f.authDomain===project+'.firebaseapp.com';
}
