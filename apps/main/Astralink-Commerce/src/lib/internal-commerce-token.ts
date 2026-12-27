import { timingSafeEqual } from 'node:crypto'
export function validInternalCommerceToken(expected: string | undefined, supplied: unknown): boolean {
 if(!expected || !/^[A-Za-z0-9_-]{32,128}$/.test(expected) || typeof supplied!=='string' || !/^[A-Za-z0-9_-]{32,128}$/.test(supplied) || supplied.length!==expected.length) return false
 return timingSafeEqual(Buffer.from(expected,'utf8'),Buffer.from(supplied,'utf8'))
}
