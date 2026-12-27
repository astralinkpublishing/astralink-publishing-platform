import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sampleInvoice} from '../src/features/billing/invoiceSample.ts';
test('sample publishing invoice exclusive tax',()=>{const s=sampleInvoice('services',1800,'exclusive','intra');assert.equal(s.total,590000);assert.equal(s.cgst+s.sgst,90000);assert.equal(s.line.quantity,1)});
test('sample copies inclusive tax preserves stated total',()=>{const s=sampleInvoice('copies',1800,'inclusive','inter');assert.equal(s.line.quantity,10);assert.equal(s.total,250000);assert.equal(s.taxable+s.igst,s.total)});
