import {isDeepStrictEqual} from 'node:util';
import {BackendHttpError} from '../foundation/auth.mjs';
import {sharedTarget} from '../foundation/shared-sandbox.mjs';

export const paidId='astralink_razorpay_test_v1';
export const testAgreement=[
  'ASTRALINK INTERNAL TEST ONLY — कोई वास्तविक अनुबंध नहीं।',
  'This simulated publishing agreement is limited to synthetic staging accounts. It creates no publishing obligation, transfer of rights, real payment, shipment or royalty entitlement.',
  'Astralink Internal Test: ₹1,000 simulated total. First test payment ₹300 after both test signatures. Remaining test payment ₹700 before activation. Five complimentary copies are simulated only.',
  'Use Razorpay Test Mode only. Activation requires verified full payment and the matching signed webhook. Do not supply real manuscripts or personal details.'
].join('\n');
export function testCatalog(){
  return {[paidId]:{planId:paidId,version:'1',active:true,planName:'Astralink Internal Test',
    currency:'INR',basePricePaise:100000,includedAuthorCopies:5,
    includedServices:['Simulated publishing workflow','Razorpay test payments only'],
    deliverables:['5 complimentary author copies (simulation only)'],
    royaltyTerms:'No actual royalty or settlement. Test only.',
    publishingTimeline:'Staging simulation only. No printing or dispatch.'}};
}
export function testSchedule(){
  return {mode:'installments',summary:'Test only • ₹300 after signing + ₹700 before activation',
    installments:[{id:'INST-01',label:'First test payment',amountPaise:30000,dueDate:null,trigger:'After signing'},
      {id:'INST-02',label:'Test balance',amountPaise:70000,dueDate:null,trigger:'Before activation'}]};
}
export function stagingPlanUid(config,env,catalog,legal){
  if(!Object.hasOwn(catalog,paidId))return null;
  const uid=env.RAZORPAY_TEST_AUTHOR_UID;
  if(!sharedTarget(config.stagingProjectId,config.productionProjectId,config.databaseId)||
     env.ASTRALINK_BACKEND_MODE!=='staging'||env.ALLOW_LIVE_PAYMENTS!=='false'||
     !/^astralink09_author_[a-f0-9]{16}$/.test(uid)||!env.ASTRALINK_SANDBOX_UIDS?.split(',').includes(uid)||
     !isDeepStrictEqual(catalog,testCatalog())||legal.trim()!==testAgreement)
    throw Error('Unrecognized staging test plan or agreement.');
  return uid;
}
export function checkTestTerms(plan,terms,legal=testAgreement){
  if(plan?.planId!==paidId)return;
  const schedule=terms?.flexiblePaymentSchedule;
  if(legal!==testAgreement||terms.agreedTotalPaise!==100000||terms.includedAuthorCopies!==5||
     terms.negotiatedDiscountPaise!==0||terms.additionalServices?.length||
     !isDeepStrictEqual(schedule,testSchedule()))
    throw new BackendHttpError(409,'TEST_TERMS_CHANGED','Restore the test agreement, five copies and ₹300 + ₹700 schedule.');
}
