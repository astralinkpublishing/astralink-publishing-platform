// Royalty voucher document model & branded PDF delegation.
// Keeps buildVoucherDocumentModel pure for Node unit tests while delegating
// all PDF downloads to the logo-branded renderer in royaltyBrandedPdf.ts.
import {
  CHANNEL_DISPLAY_NAMES,
  formatPeriodLabel,
} from './royaltyModel.ts';
import type { Channel, SettlementBatch, Statement } from './royaltyModel.ts';

export interface VoucherStatementInput {
  id: string;
  authorName: string;
  authorId?: string;
  bookTitle: string;
  period: string;
  channel: string;
  units: number;
  amount: number;
  status: 'Pending' | 'Processing' | 'Paid';
  paperbackQty?: number;
  paperbackRate?: number;
  ebookQty?: number;
  ebookRate?: number;
  plan?: string;
  royaltyRateLabel?: string;
  contractualRoyaltyTerms?: string;
  editionLabel?: string;
  isbn?: string;
  reportRef?: string;
  paymentDate?: string;
  utrReference?: string;
  notes?: string;
}

export function buildVoucherDocumentModel(input: VoucherStatementInput) {
  const isPaid = input.status === 'Paid';
  const voucherRef = isPaid ? `VCH-${input.id}` : `STMT-${input.id}`;
  const documentTitle = isPaid
    ? 'ROYALTY PAYMENT VOUCHER'
    : 'ROYALTY STATEMENT (UNPAID)';
  const subtitle = isPaid
    ? 'Author Royalty Settlement Confirmation'
    : 'Reviewed Author Royalty Statement — Pending Settlement';

  const pbQty =
    input.paperbackQty !== undefined
      ? input.paperbackQty
      : input.ebookQty === undefined
        ? input.units
        : 0;
  const ebQty = input.ebookQty ?? 0;
  const pbRate =
    input.paperbackRate !== undefined
      ? input.paperbackRate
      : pbQty > 0 && ebQty === 0
        ? Math.round(input.amount / pbQty)
        : 0;
  const ebRate =
    input.ebookRate !== undefined
      ? input.ebookRate
      : ebQty > 0 && pbQty === 0
        ? Math.round(input.amount / ebQty)
        : 0;

  const pbAmount = pbQty * pbRate;
  const ebAmount = ebQty * ebRate;
  const channelName =
    CHANNEL_DISPLAY_NAMES[input.channel as Channel] ?? input.channel;

  return {
    isPaid,
    voucherRef,
    documentTitle,
    subtitle,
    periodLabel: formatPeriodLabel(input.period),
    channelName,
    pbQty,
    pbRate,
    pbAmount,
    ebQty,
    ebRate,
    ebAmount,
    totalUnits: input.units,
    totalAmount: input.amount,
    disclaimer:
      'Non-Tax Document: This royalty voucher / statement is issued by Astralink Publishing strictly for author royalty transparency and payout records. It is NOT a GST tax invoice.',
  };
}

export async function downloadRoyaltyVoucherPdf(input: VoucherStatementInput): Promise<void> {
  const { downloadPremiumRoyaltyVoucherPdf } = await import('./royaltyBrandedPdf');
  await downloadPremiumRoyaltyVoucherPdf(input);
}

export async function downloadStatementVoucherFromRecord(
  statement: Statement,
  authorName: string,
): Promise<void> {
  const { downloadPremiumStatementVoucherFromRecord } = await import('./royaltyBrandedPdf');
  await downloadPremiumStatementVoucherFromRecord(statement, authorName);
}

export async function downloadBatchSettlementVoucherPdf(batch: SettlementBatch): Promise<void> {
  const { downloadPremiumBatchVoucherPdf } = await import('./royaltyBrandedPdf');
  await downloadPremiumBatchVoucherPdf(batch);
}
