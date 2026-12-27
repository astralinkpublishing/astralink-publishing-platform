import {createHash,randomUUID} from 'node:crypto'
import type {Firestore} from 'firebase-admin/firestore'
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
export type Claim={kind:'new';nonce:string}|{kind:'bound';customerId:string}|{kind:'conflict'}
export class CustomerIdentityRegistry {
 constructor(private readonly db:Firestore){}
 private uidRef(uid:string){return this.db.collection('commerce_customer_identities').doc(hash(uid))}
 private emailRef(email:string){return this.db.collection('commerce_customer_email_claims').doc(hash(email.toLowerCase()))}
 private customerRef(id:string){return this.db.collection('commerce_customer_reverse').doc(hash(id))}
 async claim(uid:string,email:string):Promise<Claim>{
  if(!uid||!email)throw Error('Invalid identity')
  const u=this.uidRef(uid),e=this.emailRef(email),nonce=randomUUID()
  return this.db.runTransaction(async tx=>{
   const old=await tx.get(u),data=old.data()
   if(old.exists){
    if(data?.uid===uid&&data.state==='bound'&&typeof data.customerId==='string'&&data.customerId)return {kind:'bound',customerId:data.customerId}
    return {kind:'conflict'}
   }
   if((await tx.get(e)).exists)return {kind:'conflict'}
   tx.create(u,{uid,state:'pending',nonce,emailHash:hash(email.toLowerCase()),createdAt:new Date().toISOString()})
   tx.create(e,{uid,nonce})
   return {kind:'new',nonce}
  })
 }
 async bind(uid:string,nonce:string,customerId:string):Promise<void>{
  if(!uid||!nonce||!customerId)throw Error('Invalid binding')
  const u=this.uidRef(uid),c=this.customerRef(customerId)
  await this.db.runTransaction(async tx=>{
   const old=await tx.get(u),reverse=await tx.get(c),data=old.data()
   if(data?.uid!==uid||data.state!=='pending'||data.nonce!==nonce||reverse.exists)throw Error('Identity binding conflict')
   tx.create(c,{uid,customerId})
   tx.update(u,{state:'bound',customerId,boundAt:new Date().toISOString()})
  })
 }
}
