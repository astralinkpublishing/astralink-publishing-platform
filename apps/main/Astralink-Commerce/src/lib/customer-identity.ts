import {createHash} from 'node:crypto'
type Identity={uid:string;email?:string;emailVerified:boolean}
type Customer={id:string;metadata?:Record<string,unknown>|null}
export function customerIdentityEmail(user:Identity):string {
 if(!user.uid) throw Error('Firebase UID is required')
 if(user.emailVerified&&user.email&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email.trim()))return user.email.trim().toLowerCase()
 const safe=/^[A-Za-z0-9_-]{1,128}$/.test(user.uid)?user.uid:createHash('sha256').update(user.uid).digest('hex')
 return 'uid.'+safe+'@users.astralink.in'
}
export function selectOwnedCustomer<T extends Customer>(candidates:T[],uid:string):{kind:'new'}|{kind:'owned';customer:T}|{kind:'conflict'}{
 if(!uid)return {kind:'conflict'}
 if(!candidates.length)return {kind:'new'}
 const owned=candidates.filter(c=>c.metadata?.firebase_uid===uid)
 // Never claim legacy unbound or another person's customer solely from an email match.
 if(candidates.length!==1||owned.length!==1)return {kind:'conflict'}
 return {kind:'owned',customer:owned[0]}
}
