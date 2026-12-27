import {reconcilePayment} from '../ppms/integrations.mjs';
import {get} from './core.mjs';

export async function hasCommercialReadiness(read, projectId, evidence) {
  return commercialPaymentAllowsReadiness(evidence,await get(read,'project_payment_plans/'+projectId));
}

export function commercialPaymentAllowsReadiness(evidence,plan) {
  const contract=evidence?.contract;
  if (!contract || contract.zohoEnvironment==='sandbox' || plan?.paymentEnvironment==='sandbox' || (plan?.sandboxPaidPaise??0)>0) return false;
  if (plan && (plan.agreementId!==contract.id || plan.agreementRevision!==contract.revision ||
      plan.authorId!==contract.authorId || plan.reconciliationStatus!=='balanced' || plan.outstandingPaise!==0 ||
      plan.agreedTotalPaise!==contract.amountMinor)) return false;
  if (contract.paymentSource==='unconfigured_online' && plan?.paymentEnvironment==='live') {
    return Boolean(contract.payment==='required' && contract.currency==='INR' &&
      plan.status==='settled' && plan.razorpayPaidPaise===contract.amountMinor &&
      plan.gatewayPaidPaise===contract.amountMinor && plan.paidPaise===contract.amountMinor &&
      plan.paidPaise>0 && /^plink_[a-zA-Z0-9]+$/.test(plan.razorpayLinkId??''));
  }
  if (contract.paymentSource==='authorized_offline') {
    return Boolean(contract.payment==='required' && contract.currency==='INR' && plan &&
      plan.status==='settled' && plan.paidPaise===contract.amountMinor &&
      Number.isSafeInteger(plan.paidPaise) && plan.paidPaise>0);
  }
  if (contract.paymentSource==='zoho_installments') {
    return Boolean(contract.payment==='required' && contract.currency==='INR' && contract.zohoAccountId &&
      plan?.status==='settled' && plan.gatewayPaidPaise===contract.amountMinor && plan.gatewayPaidPaise>0);
  }
  const receipt=reconcilePayment(contract,evidence.zohoPayment,evidence.medusaOrder);
  return ['verified','not_required'].includes(receipt.status);
}
