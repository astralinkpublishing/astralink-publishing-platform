import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isPdfCover, previewBlob} from '../src/domain/privatePreview.ts';

test('binary PDF preview preserves the exact bytes', async () => {
  const source = new Blob(['%PDF-1.7\n', new Uint8Array([0,255])], {type:'application/octet-stream'});
  const result = await previewBlob(source);
  assert.equal(result.type, 'application/pdf');
  assert.deepEqual(await result.arrayBuffer(), await source.arrayBuffer());
  assert.equal(source.type, 'application/octet-stream');
});

test('do not retype images, HTML or empty data as PDF', async () => {
  for (const blob of [new Blob(), new Blob(['<html>']), new Blob(['image'],{type:'image/png'})]) {
    assert.equal(await previewBlob(blob), blob);
  }
});

test('PDF covers use document preview while other covers use image preview', () => {
  assert.ok(isPdfCover('Cover.PDF'));
  assert.ok(!isPdfCover('Cover.pdf.jpg'));
  assert.ok(!isPdfCover(null));
});
