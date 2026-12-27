import {describe,it,expect} from 'vitest'
import {customerIdentityEmail,selectOwnedCustomer} from '../../src/lib/customer-identity'
describe('M02.2 customer ownership',()=>{
 it('uses verified email only and otherwise derives an identifier from UID',()=>{
  expect(customerIdentityEmail({uid:'a',email:'Author@Example.test',emailVerified:true})).toBe('author@example.test')
  expect(customerIdentityEmail({uid:'a',email:'victim@example.test',emailVerified:false})).toBe('uid.a@users.astralink.in')
  expect(customerIdentityEmail({uid:'a',emailVerified:false})).not.toBe(customerIdentityEmail({uid:'b',emailVerified:false}))
 })
 it('refuses conflicting and unbound legacy accounts even when email matches',()=>{
  expect(selectOwnedCustomer([{id:'one',metadata:{firebase_uid:'b'}}],'a')).toEqual({kind:'conflict'})
  expect(selectOwnedCustomer([{id:'one',metadata:{}}],'a')).toEqual({kind:'conflict'})
  expect(selectOwnedCustomer([{id:'one',metadata:{firebase_uid:'a'}}],'a').kind).toBe('owned')
  expect(selectOwnedCustomer([{id:'one',metadata:{firebase_uid:'a'}},{id:'two',metadata:{firebase_uid:'b'}}],'a')).toEqual({kind:'conflict'})
  expect(selectOwnedCustomer([],'a')).toEqual({kind:'new'})
 })
})
