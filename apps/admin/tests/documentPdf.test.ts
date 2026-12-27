import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoBilling} from '../src/features/billing/ledgerModel.ts';
import {createDemoProjects} from '../src/features/projects/projectModel.ts';
import {createDocumentState,createDirectProforma,ledgerDocuments} from '../src/features/billing/documentModel.ts';
import {invoiceDocumentPdf,recordDocumentPdf} from '../src/features/billing/pdfDocumentModel.ts';
test('standalone proforma is non-posting and has distinct identity',()=>{const p=createDemoProjects().find(p=>p.state==='active'&&!p.publishedDemo)!;const s=createDirectProforma(createDocumentState(),p,'Sample',100000,'2026-11-30T09:00:00Z');assert.equal(s.proformas[0].quoteId,null);assert.equal(s.proformas[0].id,'DEMO-PF-001');assert.equal(s.quotes.length,0)});
test('record PDF values come from ledger, not sample tax defaults',()=>{const b=createDemoBilling();const pdf=invoiceDocumentPdf(b,b.invoices[0],'Sample author');assert.equal(pdf.total.value,'INR 7,000.00');assert.ok(pdf.notes[0].includes('not a GST tax invoice'));const d=ledgerDocuments(b)[0];const p=recordDocumentPdf({...d,label:'Payment receipt',ref:d.invoiceId,description:d.reason,detail:d.status,createdAt:d.at},'Sample author');assert.equal(p.total.value,'INR 5,000.00')});
