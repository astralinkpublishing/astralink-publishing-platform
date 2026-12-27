import {describe,it,expect} from 'vitest';
import {assertIsolatedMain} from '../../server/isolatedGuard';
const target={projectId:'demo-astralink-m02',firestoreDatabaseId:'(default)'};
const safe={ASTRALINK_ISOLATED_SANDBOX:'true',VITE_COMBINED_STAGING:'true',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',ZOHO_PAYMENTS_ENV:'sandbox',ZOHO_PAYMENTS_DOMAIN:'IN',ALLOW_LIVE_PAYMENTS:'false'};
describe('M02 isolated Main safety',()=>{it('accepts only explicit local emulator configuration',()=>{expect(()=>assertIsolatedMain(safe,target)).not.toThrow();expect(()=>assertIsolatedMain(safe,{...target,projectId:'real-project'})).toThrow();expect(()=>assertIsolatedMain({...safe,ALLOW_LIVE_PAYMENTS:'true'},target)).toThrow();expect(()=>assertIsolatedMain({...safe,ZOHO_BOOKS_ACCESS_TOKEN:'unsafe'},target)).toThrow();expect(()=>assertIsolatedMain({...safe,MEDUSA_BACKEND_URL:'https://example.test'},target)).toThrow();});});
