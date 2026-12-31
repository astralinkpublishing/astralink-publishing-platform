import {randomUUID} from 'node:crypto';
import {assertAuthorized,BackendHttpError} from '../foundation/auth.mjs';
import {hashPayloadCanonical} from '../foundation/transactions.mjs';
import {assertCurrentApproval} from '../publishing-requests/repository.mjs';
const emailRe=/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const normal=v=>String(v??'').trim().toLowerCase();
const escape=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const error=(status,code,message)=>new BackendHttpError(status,code,message);
export function createResendStagingDelivery(config,env,fetcher=fetch){
  if(config.emailMode!=='staging_resend')return null;
  const from=normal(env.ASTRALINK_STAGING_EMAIL_FROM),key=env.ASTRALINK_STAGING_RESEND_API_KEY;
  const recipients=new Set(String(env.ASTRALINK_STAGING_EMAIL_ALLOWLIST??'').split(',').map(normal).filter(Boolean));
  if(env.ASTRALINK_BACKEND_MODE!=='staging'||env.ASTRALINK_STAGING_START_CONFIRMED!=='true'||env.ASTRALINK_STAGING_EMAIL_CONFIRMED!=='true'||!emailRe.test(from)||typeof key!=='string'||!/^re_[A-Za-z0-9_-]{12,}$/.test(key)||!recipients.size||recipients.size>20||[...recipients].some(v=>!emailRe.test(v)))throw Error('Explicit staging email configuration required.');
  return {allows:email=>recipients.has(normal(email)),portalUrl:config.authorPortalUrl,async send(message,attemptId){
    if(!recipients.has(normal(message.to)))return {status:'failed'};
    try{
      const response=await fetcher('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'astralink-staging-'+attemptId},body:JSON.stringify({from:'Astralink Publishing <'+from+'>',to:[message.to],subject:message.subject,text:message.text,html:message.html})});
      if([400,401,403,422,429].includes(response.status))return {status:'failed'};
      if(!response.ok)return {status:'unknown'};
      const payload=await response.json();
      return typeof payload.id==='string'&&/^[A-Za-z0-9_-]{4,128}$/.test(payload.id)?{status:'accepted',providerId:payload.id}:{status:'unknown'};
    }catch{return {status:'unknown'};}
  }};
}
export function buildAgreementInvitationEmail(request,portalUrl,invitation){
  const url=new URL(portalUrl);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('Invalid portal URL');
  const instructions=invitation?'Enter invitation ID '+invitation.id+' and code '+invitation.code+' under Have an invitation? Expires '+invitation.expiresAt+'. Keep the code private.':'Your author account is already linked. Open My Agreement.';
  const text='Hello '+request.authorName+',\n\nYour publishing agreement for '+request.bookTitle+' is ready for review. Astralink has signed first.\n\nSign in using the email address receiving this message: '+url.href+'\n'+instructions+'\n\nReview the terms before signing. No payment is requested in this email.\n\nAstralink Publishing';
  return {to:normal(request.authorEmail),subject:'[Staging] Your Astralink publishing agreement',text,html:'<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#14213D"><div style="background:#14213D;color:white;padding:24px;font-size:22px">Astralink Publishing</div><div style="padding:24px;background:#F4EDE0"><p style="font-size:12px">STAGING TEST EMAIL</p><h2>Your agreement is ready</h2><p>Hello '+escape(request.authorName)+',</p><p>Your publishing agreement for <strong>'+escape(request.bookTitle)+'</strong> is ready. Astralink has signed first.</p><p>Sign in with this email address.</p><p><a style="background:#14213D;color:white;padding:12px 18px;display:inline-block;border-radius:6px" href="'+escape(url.href)+'">Open My Agreement</a></p><p>'+escape(instructions)+'</p><p>Review the terms before signing. No payment is requested in this email.</p><p>Astralink Publishing</p></div></div>'};
}
export function createAgreementInvitationDelivery({db,identity,delivery,clock=()=>new Date()}){
  const now=()=>new Date(clock()).toISOString();
  function authorize(actor){assertAuthorized(actor,'author_account:manage');assertAuthorized(actor,'publishing_request:review');assertAuthorized(actor,'publishing_request:read_all');}
  function validate(row){
    if(!row)throw error(404,'NOT_FOUND','Agreement not found.');
    if(row.stage!=='awaiting_signature'||row.agreementExecuted||row.approvedSignatureOrder!=='publisher_first'||!row.firstPartyPublisherSignature||!row.authorId||!row.approvedCanonicalSha256||!emailRe.test(normal(row.authorEmail)))throw error(409,'AGREEMENT_NOT_READY','Publisher must sign the current agreement first.');
    assertCurrentApproval(row,now());
  }
  const pathFor=(id,row)=>'agreement_email_deliveries/'+hashPayloadCanonical([id,row.approvedCanonicalSha256]);
  const view=(row,enabled)=>({enabled,status:row?.status??'not_sent',attempt:row?.attempt??0,updatedAt:row?.updatedAt??null});
  return {
    async status(actor,id){
      authorize(actor);
      const row=(await db.getDoc('publishing_requests/'+id)).data();validate(row);
      const saved=(await db.getDoc(pathFor(id,row))).data();
      return view(saved,Boolean(delivery?.allows(row.authorEmail)));
    },
    async send(actor,id,input){
      authorize(actor);
      if(!input||typeof input!=='object'||Object.keys(input).some(k=>!['expectedAttempt','resend'].includes(k))||!Number.isSafeInteger(input.expectedAttempt)||input.expectedAttempt<0||typeof input.resend!=='boolean')throw error(400,'VALIDATION_ERROR','Invalid email request.');
      const requestPath='publishing_requests/'+id;
      const row=(await db.getDoc(requestPath)).data();validate(row);
      if(!delivery?.allows(row.authorEmail))throw error(503,'EMAIL_DISABLED','Automatic staging email is not configured for this recipient. Use manual draft.');
      const profile=await identity.getAuthorAccountOverview(actor,row.authorId);
      if(normal(profile.authorEmail)!==normal(row.authorEmail)||['suspended','revoked'].includes(profile.account?.status))throw error(409,'AUTHOR_PROFILE_CONFLICT','Author identity requires review.');
      const linked=['invitation_acceptance','authenticated_holder_link'].includes(profile.account?.identityProofMethod)&&['linked','active'].includes(profile.account.status);
      if(linked&&(normal(profile.account.verifiedEmail)!==normal(row.authorEmail)||!profile.account.linkedPublishingRequestIds?.includes(id)))throw error(409,'AUTHOR_PROFILE_CONFLICT','Verified author is not linked to this agreement.');
      const path=pathFor(id,row),attemptId=randomUUID();
      const claim=await db.runTransaction(async tx=>{
        const latest=(await tx.get(requestPath)).data();validate(latest);
        if(latest.approvedCanonicalSha256!==row.approvedCanonicalSha256||latest.authorId!==row.authorId||latest.authorEmail!==row.authorEmail)throw error(409,'AGREEMENT_CHANGED','Refresh the agreement.');
        const saved=(await tx.get(path)).data();
        if(saved?.status==='sending'||saved?.status==='unknown'||(saved?.attempt??0)!==input.expectedAttempt||saved&&!input.resend)return {claimed:false,saved};
        if(saved&&Date.parse(now())-Date.parse(saved.updatedAt)<60000)throw error(409,'EMAIL_COOLDOWN','Wait at least one minute before sending a new invitation.');
        if((saved?.attempt??0)>=5)throw error(409,'EMAIL_LIMIT','Invitation attempt limit reached. Contact an administrator.');
        const next={requestId:id,authorId:row.authorId,approvedRevision:row.approvedRevision,attempt:(saved?.attempt??0)+1,attemptId,status:'sending',updatedAt:now(),actorUid:actor.uid};
        tx.set(path,next);return {claimed:true,saved:next};
      });
      if(!claim.claimed)return view(claim.saved,true);
      let result={status:'failed'};
      try{
        let invitation=null;
        if(!linked){
          const issued=await identity.issueAuthorInvitation(actor,row.authorId,{invitedEmail:row.authorEmail,expiresInHours:72,note:'Staging agreement email'},{idempotencyKey:attemptId});
          if(!issued.invitationToken)throw Error('No fresh invitation');
          invitation={id:issued.invitation.id,code:issued.invitationToken,expiresAt:issued.invitation.expiresAt};
        }
        const latest=(await db.getDoc(requestPath)).data();validate(latest);
        if(latest.approvedCanonicalSha256!==row.approvedCanonicalSha256||latest.authorId!==row.authorId||latest.authorEmail!==row.authorEmail)throw Error('Agreement changed');
        // Once provider invocation starts, ambiguous outcomes must never auto-retry.
        result={status:'unknown'};
        result=await delivery.send(buildAgreementInvitationEmail(row,delivery.portalUrl,invitation),attemptId);
        if(!['accepted','failed','unknown'].includes(result?.status))result={status:'unknown'};
      }catch{}
      const saved=await db.runTransaction(async tx=>{
        const current=(await tx.get(path)).data();
        if(current?.attemptId!==attemptId)throw error(409,'EMAIL_STATE_CHANGED','Email status requires administrator review.');
        const next={...current,status:result.status,providerId:result.status==='accepted'&&typeof result.providerId==='string'?result.providerId:null,updatedAt:now()};
        tx.set(path,next);return next;
      });
      return view(saved,true);
    }
  };
}
