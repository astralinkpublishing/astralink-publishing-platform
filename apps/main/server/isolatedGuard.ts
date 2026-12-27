export function assertIsolatedMain(env:NodeJS.ProcessEnv,target:{projectId:string;firestoreDatabaseId?:string}){
 if(env.ASTRALINK_ISOLATED_SANDBOX!=='true')return;
 if(target.projectId!=='demo-astralink-m02'||target.firestoreDatabaseId!=='(default)'||env.VITE_COMBINED_STAGING!=='true'||env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||env.ZOHO_PAYMENTS_ENV!=='sandbox'||env.ZOHO_PAYMENTS_DOMAIN!=='IN'||env.ALLOW_LIVE_PAYMENTS!=='false')throw Error('Unsafe isolated Main target');
 for(const key of Object.keys(env))if(env[key]&&(/^(ZOHO_BOOKS_|ZOHO_PAYMENTS_(?!ENV$|DOMAIN$)|GOOGLE_APPLICATION_CREDENTIALS$|PPMS_|MEDUSA_BACKEND_URL$|MEDUSA_PUBLISHABLE_KEY$)/.test(key)))throw Error('External credential prohibited in isolated Main: '+key);
}
