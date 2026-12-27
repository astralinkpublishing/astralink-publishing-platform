import {afterEach,describe,expect,it,vi} from 'vitest';
import {createHttpCanonicalAgreementVerifier,normalizeTrustedAgreementVerifyUrl} from '../../server/purchase-intents/service';
import {dispatchPpmsOnboardingHttp,type PlanCheckoutOrder} from '../../server/zoho-payments/reconciliation';
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
const request={agreementId:'AGR-FIXTURE',intentRef:'INT-FIXTURE',ownerUid:'owner-fixture'};
const valid={...request,planId:'orbit',version:'2026.1',status:'executed',termsHash:'a'.repeat(32),signedAt:'2025-01-01T00:00:00.000Z'};
function stubResponse(value:unknown,status=200){
 const fn=vi.fn(async()=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}}));
 vi.stubGlobal('fetch',fn);return fn;
}
describe('Canonical PPMS integration contract (simulated HTTP)',()=>{
 it('rejects unsafe URL forms before transport',()=>{
  for(const url of ['https://[::1]/api','https://[fd00::1]/api','https://100.64.0.1/api','https://example.test:8443/api','https://example.test/api?x=1','https://example.test/api#x','https://example.test./api']) expect(normalizeTrustedAgreementVerifyUrl(url)).toBe('');
  expect(normalizeTrustedAgreementVerifyUrl('https://ppms.example.test/v1/')).toBe('https://ppms.example.test/v1');
 });
 it('accepts only a scoped, executed agreement with actual signature time',async()=>{
  vi.stubEnv('PPMS_AGREEMENT_VERIFY_URL','https://ppms.example.test/v1');vi.stubEnv('PPMS_AGREEMENT_SERVICE_TOKEN','fixture-only');
  const fetcher=stubResponse(valid);
  expect(await createHttpCanonicalAgreementVerifier().verifyAgreement(request)).toMatchObject(valid);
  expect(fetcher).toHaveBeenCalledWith('https://ppms.example.test/v1/verify?agreementId=AGR-FIXTURE&intentRef=INT-FIXTURE',expect.objectContaining({redirect:'error',headers:expect.objectContaining({'X-Astralink-Owner-Uid':request.ownerUid})}));
  for(const bad of [{...valid,ownerUid:'other'},{...valid,intentRef:'other'},{...valid,agreementId:'other'},{...valid,status:'unknown'},{...valid,signedAt:undefined},{...valid,signedAt:'not-a-date'},{...valid,signedAt:'2999-01-01T00:00:00Z'},{...valid,termsHash:1},{...valid,expiresAt:'invalid'}]){
   stubResponse(bad);expect(await createHttpCanonicalAgreementVerifier().verifyAgreement(request)).toBeNull();
  }
  stubResponse({},404);expect(await createHttpCanonicalAgreementVerifier().verifyAgreement(request)).toBeNull();
  stubResponse({},503);await expect(createHttpCanonicalAgreementVerifier().verifyAgreement(request)).rejects.toThrow();
 });
 it('never treats missing, wrong-order or pending PPMS acknowledgement as fulfilled',async()=>{
  vi.stubEnv('PPMS_ONBOARDING_WEBHOOK_URL','https://ppms.example.test/onboarding');vi.stubEnv('PPMS_ONBOARDING_SERVICE_TOKEN','fixture-only');
  const order={orderId:'order-fixture',userId:request.ownerUid,agreementId:request.agreementId} as PlanCheckoutOrder;
  const ack={onboardingId:'project-fixture',orderId:order.orderId,ownerUid:order.userId,agreementId:order.agreementId,status:'onboarded'};
  for(const bad of [{},{...ack,status:'pending'},{...ack,orderId:'other'},{...ack,ownerUid:'other'},{...ack,agreementId:'other'},{...ack,onboardingId:''}]){
   stubResponse(bad);await expect(dispatchPpmsOnboardingHttp(order)).rejects.toThrow('acknowledgement');
  }
  const fetcher=stubResponse(ack);
  expect(await dispatchPpmsOnboardingHttp(order)).toEqual({onboardingId:ack.onboardingId,status:'onboarded'});
  expect(fetcher).toHaveBeenCalledWith('https://ppms.example.test/onboarding',expect.objectContaining({headers:expect.objectContaining({'Idempotency-Key':'ppms-onboard-order-fixture'})}));
 });
});
