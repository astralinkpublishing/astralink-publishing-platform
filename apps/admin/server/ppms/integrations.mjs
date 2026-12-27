// Only authenticated provider responses may be passed to this module by a trusted adapter.
const isRef = value => typeof value === 'string' && value.length > 0 && value.length <= 200;
const isAmount = value => Number.isSafeInteger(value) && value >= 0;

export function reconcilePayment(contract, zohoPayment, medusaOrder) {
  if (contract.payment === 'waived') return { status: 'not_required' };
  if (contract.payment !== 'required' || !isAmount(contract.amountMinor) || contract.amountMinor === 0 ||
      !/^[A-Z]{3}$/.test(contract.currency) || !isRef(contract.paymentId) || !isRef(contract.zohoAccountId)) {
    return { status: 'configuration_required' };
  }
  if (!zohoPayment) return { status: 'waiting' };
  if (zohoPayment.provider !== 'zoho_payments' || zohoPayment.id !== contract.paymentId ||
      zohoPayment.accountId !== contract.zohoAccountId || zohoPayment.projectId !== contract.projectId ||
      zohoPayment.currency !== contract.currency || !isAmount(zohoPayment.capturedMinor) ||
      !isAmount(zohoPayment.refundedMinor) || zohoPayment.refundedMinor > zohoPayment.capturedMinor) {
    return { status: 'reconciliation_required' };
  }
  if (contract.medusaOrderId && (!medusaOrder || medusaOrder.provider !== 'medusa' ||
      medusaOrder.id !== contract.medusaOrderId || medusaOrder.projectId !== contract.projectId ||
      medusaOrder.paymentId !== zohoPayment.id || medusaOrder.currency !== contract.currency ||
      medusaOrder.amountMinor !== contract.amountMinor || medusaOrder.paymentStatus !== 'captured')) {
    return { status: 'reconciliation_required' };
  }
  if (zohoPayment.status !== 'captured' || zohoPayment.disputed !== false ||
      zohoPayment.capturedMinor - zohoPayment.refundedMinor !== contract.amountMinor) {
    return { status: 'waiting' };
  }
  return { status: 'verified', paymentId: zohoPayment.id };
}

// Invoice references retain synchronization state independently of authorization to proceed.
export function reconcileInvoice(expected, invoice) {
  if (!isRef(expected.organizationId) || !isRef(expected.projectId) || !isRef(expected.invoiceId)) {
    return { status: 'configuration_required' };
  }
  if (!invoice) return { status: 'waiting' };
  if (invoice.provider !== 'zoho_books' || invoice.organizationId !== expected.organizationId ||
      invoice.projectId !== expected.projectId || invoice.id !== expected.invoiceId) {
    return { status: 'reconciliation_required' };
  }
  return { status: 'synced', invoiceId: invoice.id };
}
