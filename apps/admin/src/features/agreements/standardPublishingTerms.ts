export type AgreementClauseSection = {
  id: string;
  heading: string;
  body: string;
};

export const AGREEMENT_PREAMBLE_TEXT =
  'This Book Publishing Agreement ("Agreement") is entered into between Astralink Publishing, Jaipur, Rajasthan ("Publisher") and the undersigned Author ("Author") for the editorial preparation, production, ISBN registration, print/digital distribution, and royalty administration of the Work specified herein. Both parties agree that electronic execution under Section 10A of the Information Technology Act, 2000 (India) is legally binding and enforceable.';

export const DEFAULT_AGREEMENT_CLAUSES: readonly AgreementClauseSection[] = [
  {
    id: 'clause-1',
    heading: '1. Grant of Non-Exclusive Publishing Rights',
    body: 'The Author grants the Publisher a non-exclusive, worldwide license to typeset, design, assign ISBN, print, publish, distribute, and market the Work in paperback, hardcover, and/or digital (eBook) formats as specified in the Selected Publishing Plan. The Author retains 100% copyright ownership of the Work at all times.',
  },
  {
    id: 'clause-2',
    heading: '2. Author Warranties & Originality',
    body: 'The Author warrants that the Work is original, does not infringe any third-party copyright, trademark, privacy, or intellectual property right, and contains no unlawful or defamatory material. The Author agrees to indemnify the Publisher against claims arising from any breach of this warranty.',
  },
  {
    id: 'clause-3',
    heading: '3. Publishing Plan & Scope of Deliverables',
    body: 'The Publisher shall deliver the exact editorial, design, ISBN, complimentary copies, distribution, and marketing deliverables listed under the Selected Plan & Deliverables schedule in this Agreement. Any out-of-scope add-ons requested later will be documented mutually in writing.',
  },
  {
    id: 'clause-4',
    heading: '4. Manuscript Submission & Proof Approval',
    body: 'The Author shall submit the final manuscript and required metadata. Prior to printing and marketplace distribution, the Publisher shall share interior and cover proofs via the Author Portal. Production moves to print/release only after the Author records explicit proof approval.',
  },
  {
    id: 'clause-5',
    heading: '5. ISBN Allocation & Metadata Rights',
    body: 'The Publisher shall allocate official Indian ISBN(s) registered under Astralink Publishing imprint for each contracted format. ISBNs issued by the Publisher remain registered to the Publisher imprint and are non-transferable.',
  },
  {
    id: 'clause-6',
    heading: '6. Pricing, Print-on-Demand & Distribution',
    body: 'The MRP and digital list price shall be determined mutually taking into account page count, trim size, production cost, and marketplace distribution fees. Books are distributed through Print-on-Demand (POD) and major online Indian/international retail channels covered by the chosen plan.',
  },
  {
    id: 'clause-7',
    heading: '7. Royalty Calculation & Transparent Reporting',
    body: 'The Author receives the agreed Net Profit Royalty percentage stated in this Agreement on every verified copy sold through distribution partners (Net Profit = Retail MRP minus Printing Cost and Retail Channel Commission). Monthly royalty statements are made accessible in the Author Portal.',
  },
  {
    id: 'clause-8',
    heading: '8. Royalty Disbursement Schedule',
    body: 'Royalties settled by distribution channels are consolidated and disbursed directly to the Author’s verified Bank Account or UPI ID as per the Publisher’s monthly payout cycle, subject to a minimum payout threshold of INR 500 (balances below threshold carry forward automatically).',
  },
  {
    id: 'clause-9',
    heading: '9. Complimentary & Discounted Author Copies',
    body: 'Complimentary copies included in the Selected Plan are dispatched to the Author’s confirmed address following print release. Additional author copies may be ordered at subsidized author print cost plus actual courier charges.',
  },
  {
    id: 'clause-10',
    heading: '10. Publishing Fee & Payment Schedule',
    body: 'Where a publishing package fee applies, payments follow the milestone schedule stated in this Agreement. Package fees cover non-refundable professional production services once the corresponding production milestone has commenced.',
  },
  {
    id: 'clause-11',
    heading: '11. Term, Renewal & Non-Exclusive Termination',
    body: 'This Agreement remains effective for the Initial Term specified herein and renews automatically unless either party provides 30 days written notice. Upon termination, the Publisher will delist its imprint edition within 45 days and settle all accrued net royalties due to the Author.',
  },
  {
    id: 'clause-12',
    heading: '12. Confidentiality & Data Protection',
    body: 'Personal identity proofs (Govt. ID details), banking/UPI credentials, manuscripts, and commercial terms shared under this Agreement are kept strictly confidential and used solely for legal contract execution, publishing production, and royalty settlement.',
  },
  {
    id: 'clause-13',
    heading: '13. Electronic Execution (IT Act Section 10A)',
    body: 'Both parties expressly consent to executing this Agreement electronically using digital signatures, verified Government ID attestation, and timestamped audit hashes in accordance with Section 10A of the Information Technology Act, 2000 (India).',
  },
  {
    id: 'clause-14',
    heading: '14. Governing Law & Jaipur Jurisdiction',
    body: 'This Agreement shall be governed by and construed in accordance with the laws of India. Any disputes arising out of or relating to this Agreement shall be resolved amicably first, failing which they shall be subject to the exclusive jurisdiction of the competent courts at Jaipur, Rajasthan.',
  },
];

