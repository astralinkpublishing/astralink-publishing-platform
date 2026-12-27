import assert from 'node:assert/strict';
import {test} from 'node:test';
import {invitationDestination} from '../src/domain/invitationDestination.ts';

const origin='https://publisher.example';
test('mounted Admin sends the author to the same site agreement inbox',()=>{
  assert.equal(invitationDestination('', '/admin/',origin,origin),origin+'/account?accountTab=agreements');
});
test('standalone and cross-origin deployments still require an explicit destination',()=>{
  assert.equal(invitationDestination('', '/',origin,origin),null);
  assert.equal(invitationDestination('', '/admin/',null,origin),null);
  assert.equal(invitationDestination('', '/admin/','https://other.example',origin),null);
  assert.equal(invitationDestination('https://authors.example/review','/',null,origin),'https://authors.example/review');
});
test('invalid configured URLs fail closed even in a mounted build',()=>{
  for(const target of ['http://x.example','https://u@x.example','https://x.example/?token=private','https://x.example/#staff','bad']){
    assert.equal(invitationDestination(target,'/admin/',origin,origin),null);
  }
  assert.equal(invitationDestination('','/admin/','http://x.example','http://x.example'),null);
});
