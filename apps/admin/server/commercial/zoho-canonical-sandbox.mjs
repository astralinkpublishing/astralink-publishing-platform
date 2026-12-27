import {BackendHttpError} from '../foundation/auth.mjs';
const unavailable=()=>new BackendHttpError(503,'ZOHO_SANDBOX_UNAVAILABLE','Zoho sandbox is unavailable. Reconcile the existing attempt before retrying.');
const conflict=()=>new BackendHttpError(409,'ZOHO_SANDBOX_MISMATCH','Zoho sandbox evidence does not match the reserved payment.');
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const account=v=>typeof v==='string'&&/^\d{4,30}$/.test(v);
const millis=v=>Number.isSafeInteger(v)&&v>0?(v<100_000_000_000?v*1000:v):NaN;
// Never round provider amounts; a missing value is not zero.
export function exactMinorUnits(value){
  if(typeof value!=='string'&&typeof value!=='number')throw conflict();
  const text=String(value);
  if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(text))throw conflict();
  const [whole,fraction='']=text.split('.');
  const amount=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  if(!Number.isSafeInteger(amount)||amount<0||amount>1_000_000_000_000)throw conflict();
  return amount;
}
// Source: Zoho India online payment session and payments API documentation.
// Explicitly sandbox-only. A trusted server token supplier is mandatory;
// no credentials or live endpoints can be supplied by the browser.
export function createZohoCanonicalSandboxAdapter({confirmed=false,environment,accountId,getSandboxAccessToken,fetcher=fetch,clock=()=>new Date()}={}){
  if(confirmed!==true||environment!=='sandbox'||!account(accountId)||typeof getSandboxAccessToken!=='function')return {configured:false,environment:'sandbox'};
  async function request(method,path,body){
    let token;
    try{token=await getSandboxAccessToken();}catch{throw unavailable();}
    if(typeof token!=='string'||!token||token.length>4096||/\s/.test(token))throw unavailable();
    let response,payload;
    try{
      response=await fetcher('https://paymentssandbox.zoho.in/api/v1'+path+'?account_id='+encodeURIComponent(accountId),{
        method,redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(10000),
        headers:{Authorization:'Zoho-oauthtoken '+token,Accept:'application/json','Content-Type':'application/json'},
        ...(body?{body:JSON.stringify(body)}:{})});
      if(!response.ok)throw unavailable();
      payload=await response.json();
    }catch{throw unavailable();}
    if(payload?.code!==0)throw unavailable();
    return payload;
  }
  function checkInput(input){
    if(input?.accountId!==accountId||!id(input.reference)||input.reference.length>50)throw conflict();
  }
  async function createSession(input){
    checkInput(input);
    if(input.currency!=='INR'||!Number.isSafeInteger(input.amountMinor)||input.amountMinor<1||input.amountMinor>1_000_000_000_000)throw conflict();
    const result=await request('POST','/paymentsessions',{amount:input.amountMinor/100,currency:'INR',description:'Astralink publishing agreement sandbox test',reference_number:input.reference,expires_in:900,max_retry_count:1});
    const s=result.payments_session;
    if(!id(s?.payments_session_id)||s.reference_number!==input.reference||s.currency!=='INR'||exactMinorUnits(s.amount)!==input.amountMinor)throw conflict();
    // Zoho online session response documents creation/expiry timestamps, not a required status.
    // Require positive ordered timestamps and a remaining lifetime (seconds or milliseconds).
    const created=millis(s.created_time),expiry=millis(s.expiry_time),now=new Date(clock()).getTime();
    if(!Number.isFinite(created)||!Number.isFinite(expiry)||created>now+60_000||expiry<=now||expiry<=created||expiry-created>900_000)throw conflict();
    return {provider:'zoho_payments',environment:'sandbox',accountId,sessionId:s.payments_session_id,reference:input.reference,amountMinor:input.amountMinor,currency:'INR',status:'created'};
  }
  async function retrieveSession(input){
    checkInput(input);
    if(!id(input.sessionId))throw conflict();
    const result=await request('GET','/paymentsessions/'+encodeURIComponent(input.sessionId));
    const session=result.payments_session;
    if(session?.payments_session_id!==input.sessionId||session.reference_number!==input.reference||
       session.currency!=='INR'||exactMinorUnits(session.amount)!==input.amountMinor||
       !Array.isArray(session.payments)||session.payments.length>10||
       session.payments.some(payment=>!id(payment?.payment_id)||typeof payment.status!=='string'))throw conflict();
    const successes=session.payments.filter(payment=>payment.status==='succeeded');
    const failures=session.payments.filter(payment=>payment.status==='failed');
    if(session.status==='succeeded'&&successes.length===1&&failures.length===session.payments.length-1){
      return {status:'captured',paymentId:successes[0].payment_id};
    }
    const expiry=millis(session.expiry_time);
    if(session.status==='expired'&&expiry<=new Date(clock()).getTime()&&failures.length===session.payments.length){
      return {status:'expired'};
    }
    return {status:expiry>new Date(clock()).getTime()&&['created','active','pending'].includes(session.status)?'pending':'needs_review'};
  }
  async function retrieveCapture(input){
    checkInput(input);
    if(!id(input.paymentId)||!id(input.sessionId))throw conflict();
    const result=await request('GET','/payments/'+encodeURIComponent(input.paymentId));
    const p=result.payment;
    // The documented status enum includes disputed, blocked and refunded.
    // Only succeeded plus explicitly zero refunded amount is accepted.
    if(p?.payment_id!==input.paymentId||p.payments_session_id!==input.sessionId||p.reference_number!==input.reference||
       p.currency!=='INR'||p.status!=='succeeded'||exactMinorUnits(p.amount_refunded)!==0)throw conflict();
    const captured=exactMinorUnits(p.amount_captured);
    if(captured<=0||captured!==exactMinorUnits(p.amount))throw conflict();
    return {provider:'zoho_payments',environment:'sandbox',accountId,sessionId:input.sessionId,reference:input.reference,paymentId:input.paymentId,
      status:'captured',currency:'INR',amountMinor:captured,refundedMinor:0,disputed:false};
  }
  return {configured:true,environment:'sandbox',accountId,createSession,retrieveSession,retrieveCapture};
}
