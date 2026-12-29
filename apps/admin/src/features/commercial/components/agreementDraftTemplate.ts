import type {PublishingRequestDocumentV1} from '../../../backend/contracts';
/** Draft scaffold only. Unknown legal policy must be completed by the authorized publisher. */
export function agreementDraftTemplate(request:PublishingRequestDocumentV1):string{
 const t=request.agreementTerms,p=request.selectedPlanSnapshot;
 const money=(paise:number)=>'INR '+(paise/100).toFixed(2);
 return [
 'PUBLISHING AGREEMENT',
 'Publisher: Astralink Publishing',
 'Author: '+request.authorName,
 'Work: '+request.bookTitle,
 'Publishing plan: '+p.planName,
 '',
 '1. Publishing services',
 ...(t?.customizedDeliverables??p.deliverables).map(s=>'- '+s),
 ...(t?.additionalServices??[]).map(s=>'- '+s.name+' ('+money(s.pricePaise)+')'),
 '',
 '2. Commercial terms',
 'Agreed publishing charges: '+money(request.agreedTotalPaise),
 'Payment schedule: '+(t?.flexiblePaymentSchedule.summary??'As mutually agreed'),
 ...(t?.flexiblePaymentSchedule.installments??[]).map(i=>i.label+': '+money(i.amountPaise)+' '+i.trigger),
 'Included author copies: '+(t?.includedAuthorCopies??p.includedAuthorCopies),
 'Royalty: '+(t?.royaltyTerms??p.royaltyTerms),
 'Publishing timeline: '+(t?.publishingTimeline??p.publishingTimeline),
 t?.specialConditions?'Special conditions: '+t.specialConditions:'',
 '',
 '3. Rights, copyright and term',
 '[REVIEW: Insert publisher-approved rights, copyright, exclusivity, term and termination clauses.]',
 '',
 '4. Payment, cancellation and refunds',
 '[REVIEW: Insert applicable payment, taxes, refund and cancellation policy.]',
 '',
 '5. Other legal conditions',
 '[REVIEW: Insert applicable warranties, proof approval, distribution, privacy and governing law conditions.]',
 '',
 '6. Electronic acceptance',
 'Both parties agree to electronic acceptance of this document and its approved commercial schedule. Each party signs using their authenticated account and typed name.',
 ].join('\n');
}

import { resolveMasterAnnexureText } from '../../agreements/agreementModel.ts';
import type { PublisherAgreementSettings } from '../../agreements/agreementModel.ts';

export function masterDraft(_r: PublishingRequestDocumentV1, s: PublisherAgreementSettings): string {
  return resolveMasterAnnexureText(s);
}

