import type {PublishingRequestDocumentV1} from '../../../backend/contracts.ts';

export function agreementStudioDocument(request:PublishingRequestDocumentV1,legalDraft:string){
 const approved=Boolean(request.approvedCanonicalSha256&&request.approvedRevision);
 const executed=request.agreementExecuted===true;
 const locked=executed||approved||request.stage==='cancelled'||request.stage==='rejected'||request.stage==='author_activation';
 const terms=request.agreementTerms;
 const plan=request.selectedPlanSnapshot;
 const legalText=locked?request.approvedLegalText??'':legalDraft;
 return {
   approved,executed,locked,legalText,
   legalSource:locked?(legalText?'approved':'missing'):(legalText?(legalText===request.legalDraft?.text?'saved_draft':'local_draft'):'missing'),
   revisionLabel:approved?'Approved revision '+request.approvedRevision:'Working revision '+request.revision,
   bookTitle:request.bookTitle,authorName:request.authorName,planName:plan.planName,
   agreedTotalPaise:request.agreedTotalPaise,
   deliverables:terms?.customizedDeliverables??plan.deliverables,
   authorCopies:terms?.includedAuthorCopies??plan.includedAuthorCopies,
   royalty:terms?.royaltyTerms??plan.royaltyTerms,
   timeline:terms?.publishingTimeline??plan.publishingTimeline,
   paymentSummary:terms?.flexiblePaymentSchedule.summary??'Not specified',
   installments:terms?.flexiblePaymentSchedule.installments??[],
   additionalServices:terms?.additionalServices??[],
   discountPaise:terms?.negotiatedDiscountPaise??0,
   specialConditions:terms?.specialConditions??'',
   approvedDigest:request.approvedCanonicalSha256??null,
   executionRef:executed?request.executedAgreementRef:null,
   changeCount:request.requestedChanges.length,
 };
}
