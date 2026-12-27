import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyStagingChromium,launchAgreementChromium} from '../publishing-requests/agreement-chromium.mjs';

test('staging requires sandboxed offline PDF generation and closes the browser',async()=>{
  let closed=false;
  await verifyStagingChromium(async options=>{
    assert.equal(options.chromiumSandbox,true);
    assert.ok(!options.args.includes('--no-sandbox'));
    return {newPage:async settings=>{
      assert.deepEqual(settings,{offline:true,javaScriptEnabled:false});
      return {pdf:async()=>Buffer.from('%PDF-1.7')};
    },close:async()=>{closed=true;}};
  });
  assert.ok(closed);
  assert.equal(await launchAgreementChromium(true,async options=>options.chromiumSandbox),true);
});

test('no unsandboxed fallback and no browser leak on failed probe',async()=>{
  let calls=0,closed=false;
  await assert.rejects(verifyStagingChromium(async()=>{calls++;throw Error('sandbox blocked');}),/sandbox blocked/);
  assert.equal(calls,1);
  await assert.rejects(verifyStagingChromium(async()=>({
    newPage:async()=>({pdf:async()=>Buffer.from('invalid')}),close:async()=>{closed=true;}
  })),/PDF probe failed/);
  assert.ok(closed);
});
