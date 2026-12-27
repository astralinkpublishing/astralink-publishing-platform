import {describe,it,expect} from 'vitest'
import {validInternalCommerceToken} from '../../src/lib/internal-commerce-token'
describe('internal commerce boundary',()=>{
 it('fails closed for missing, malformed or incorrect credentials',()=>{
  const expected='x'.repeat(40)
  for(const value of [undefined,null,'',[], 'x'.repeat(39),'y'.repeat(40),'é'.repeat(40)])expect(validInternalCommerceToken(expected,value)).toBe(false)
  expect(validInternalCommerceToken(undefined,expected)).toBe(false)
  expect(validInternalCommerceToken('short','short')).toBe(false)
  expect(validInternalCommerceToken(expected,expected)).toBe(true)
 })
})
