import {readFile} from 'node:fs/promises';
import {inspectReleaseConfig,loadReviewedPlanCatalog} from '../server/foundation/release-preflight.mjs';
import {validateStagingEnvironment} from '../server/foundation/staging-config.mjs';
import {paidId,stagingPlanUid,testSchedule} from '../server/publishing-requests/paid-test-plan.mjs';
import {createUnicodeAgreementPdfRenderer} from '../server/publishing-requests/unicode-agreement-pdf.mjs';
import assert from 'node:assert/strict';

const config=JSON.parse(await readFile('/app/staging-test/config.json','utf8'));
const report=await inspectReleaseConfig(config);
assert.ok(report.configurationValid,JSON.stringify(report.issues));
const uid='astralink09_author_0000000000000000',service='astralink-publishing-staging';
const env={ASTRALINK_BACKEND_MODE:'staging',ASTRALINK_STAGING_START_CONFIRMED:'true',
  GOOGLE_CLOUD_PROJECT:config.stagingProjectId,ASTRALINK_STAGING_PROJECT_NUMBER:'709922153883',
  ASTRALINK_DATABASE_ID:config.databaseId,ASTRALINK_PRIVATE_BUCKET:config.privateBucket,
  ALLOW_LIVE_PAYMENTS:'false',ASTRALINK_SANDBOX_UIDS:uid+',astralink09_staff_0000000000000000',
  RAZORPAY_TEST_AUTHOR_UID:uid,ASTRALINK_STAGING_INGRESS:'cloud-run',K_SERVICE:service,
  K_REVISION:service+'-offline',K_CONFIGURATION:service,PORT:'8080'};
assert.equal(validateStagingEnvironment(config,env).signingEnabled,false);
const catalog=await loadReviewedPlanCatalog(config);
const text=await readFile(config.legalTemplatePath,'utf8');
assert.equal(stagingPlanUid(config,env,catalog,text),uid);
const plan=catalog[paidId];
assert.deepEqual(testSchedule().installments.map(i=>i.amountPaise),[30000,70000]);
console.log('Offline preflight OK. ₹1,000 test only | ₹300 + ₹700 | 5 simulated copies');
const render=createUnicodeAgreementPdfRenderer({...config,chromiumSandbox:true});
const pdf=await render({executionRef:'SIMULATION-ONLY',evidenceSha256:'0'.repeat(64),
  payload:{bookTitle:'भारत की कहानी',authorName:'Test Author',approvedRevision:1,agreedTotalPaise:plan.basePricePaise,
    selectedPlanSnapshot:plan,agreementTerms:{flexiblePaymentSchedule:testSchedule()},legalDocument:{text}},
  authorSignature:{typedName:'TEST ONLY',approvedCanonicalSha256:'1'.repeat(64)},publisherSignature:{typedName:'TEST ONLY'}});
console.log('Synthetic bilingual agreement PDF generated in memory:',pdf.length,'bytes');
