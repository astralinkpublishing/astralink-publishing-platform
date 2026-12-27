import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, outstanding, matches, modules, money } from '../src/domain/workspace.ts';
test('all eight routes resolve and malformed routes fall back',()=>{
  for(const m of modules) assert.equal(parseRoute('#/'+m.id),m.id);
  assert.equal(parseRoute('#/projects/DEMO-P01'),'projects');
  assert.equal(parseRoute('#/unknown'),'dashboard');
  assert.equal(parseRoute(''),'dashboard');
});
test('operational balance uses integer minor units',()=>{
  assert.equal(outstanding(1200000,500000),700000);
  assert.equal(outstanding(800000,800000),0);
  assert.equal(outstanding(800000,900000),0);
  assert.match(money(700000),/7,000/);
});
test('search is case insensitive and covers record metadata',()=>{
  const row={id:'DEMO-A01',name:'Sample author A',detail:'The Quiet River',status:'Active',note:'Demo'};
  assert.equal(matches(row,' QUIET '),true);
  assert.equal(matches(row,'demo-a01'),true);
  assert.equal(matches(row,'active'),true);
  assert.equal(matches(row,'unrelated'),false);
});
