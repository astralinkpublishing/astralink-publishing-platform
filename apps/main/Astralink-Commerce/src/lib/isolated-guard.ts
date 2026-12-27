// Defense in depth for the dedicated isolated runner. No production settings accepted.
export function assertIsolatedCommerce(env:NodeJS.ProcessEnv){
 if(env.ASTRALINK_ISOLATED_SANDBOX!=='true')return;
 const exact:Record<string,string>={DATABASE_URL:'postgresql://astralink_sandbox:sandbox_only_local@127.0.0.1:5433/astralink_medusa_sandbox',REDIS_URL:'redis://127.0.0.1:6380/1',FIREBASE_PROJECT_ID:'demo-astralink-m02',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',ZOHO_PAYMENTS_ENV:'sandbox',ZOHO_PAYMENTS_DOMAIN:'IN',ALLOW_LIVE_PAYMENTS:'false'};
 for(const [key,value] of Object.entries(exact))if(env[key]!==value)throw Error('Unsafe isolated commerce setting: '+key);
 for(const key of Object.keys(env))if(env[key]&&(/^(ZOHO_BOOKS_|ZOHO_PAYMENTS_(?!ENV$|DOMAIN$)|GOOGLE_APPLICATION_CREDENTIALS$|PPMS_)/.test(key)))throw Error('External credential prohibited in isolated commerce: '+key);
}
