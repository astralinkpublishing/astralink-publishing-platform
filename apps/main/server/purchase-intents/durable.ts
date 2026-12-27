import { createHash } from 'node:crypto';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { PurchaseIntentStore, createHttpCanonicalAgreementVerifier } from './service';
import type { CanonicalAgreementVerifier, PurchaseIntentRecord } from './types';

type IntentInput = Parameters<PurchaseIntentStore['upsertIntent']>[0];
type BindInput = Parameters<PurchaseIntentStore['bindMedusaCart']>;
type VerifyInput = Parameters<PurchaseIntentStore['verifyIntentAgreement']>[0];
type GateInput = Parameters<PurchaseIntentStore['assertPayableGate']>[0];
type Mutation = ReturnType<PurchaseIntentStore['upsertIntent']>;
type VersionedIntent = PurchaseIntentRecord & { revision: number };
const key = (value: string) => createHash('sha256').update(value).digest('hex');

export class DurableIntentStore {
  constructor(private db: Firestore, private verifier: CanonicalAgreementVerifier = createHttpCanonicalAgreementVerifier()) {}
  getVerifier() { return this.verifier; }
  private intent(id: string) { return this.db.collection('purchase_intents').doc(key(id)); }
  private cart(id: string) { return this.db.collection('purchase_intent_carts').doc(key(id)); }

  async getByIntentRef(id: string) {
    return (await this.intent(id).get()).data() as VersionedIntent | undefined ?? null;
  }
  async getByCartId(id: string) {
    const ref = (await this.cart(id).get()).get('intentRef');
    if (typeof ref !== 'string') return null;
    const record = await this.getByIntentRef(ref);
    return record?.cart.cartId === id ? record : null;
  }
  private save(tx: Transaction, old: VersionedIntent | undefined, next: PurchaseIntentRecord) {
    const record = { ...next, revision: (old?.revision ?? 0) + 1 };
    tx.set(this.intent(record.intentRef), JSON.parse(JSON.stringify(record)));
    return record;
  }
  private async mutate(id: string, apply: (model: PurchaseIntentStore) => Mutation):Promise<Mutation> {
    return this.db.runTransaction(async tx => {
      const old = (await tx.get(this.intent(id))).data() as VersionedIntent | undefined;
      const model = new PurchaseIntentStore(this.verifier, old);
      const result = apply(model);
      if (!result.record) return result;
      const before = old?.cart.cartId;
      const after = result.record.cart.cartId;
      if (after && before !== after) {
        const target = this.cart(after);
        const binding = await tx.get(target);
        if (binding.exists && binding.get('intentRef') !== id)
          return { statusCode:409, error:'Cart already belongs to a different purchase intent.' };
        tx.set(target,{intentRef:id});
      }
      if (before && before !== after) tx.delete(this.cart(before));
      return {record:this.save(tx,old,result.record)};
    });
  }
  upsertIntent(input: IntentInput) { return this.mutate(input.intentRef, model => model.upsertIntent(input)); }
  bindMedusaCart(...args: BindInput) { return this.mutate(args[0], model => model.bindMedusaCart(...args)); }

  private async verify(old: VersionedIntent | null, check: (model: PurchaseIntentStore) => ReturnType<PurchaseIntentStore['assertPayableGate']>) {
    const result = await check(new PurchaseIntentStore(this.verifier,old ?? undefined));
    if (!old || !result.record || result.record === old) return result;
    return this.db.runTransaction(async tx => {
      const current = await tx.get(this.intent(old.intentRef));
      if (current.get('revision') !== old.revision) return {
        gate:{allowed:false,code:'TERMS_CHANGED_RESIGN_REQUIRED' as const,statusCode:409,requiresResigning:true,message:'The purchase changed during agreement verification.'}
      };
      return {gate:result.gate,record:this.save(tx,old,result.record!)};
    });
  }
  async verifyIntentAgreement(input: VerifyInput) {
    return this.verify(await this.getByIntentRef(input.intentRef), model => model.verifyIntentAgreement(input));
  }
  async assertPayableGate(input: GateInput) {
    const old = input.intentRef ? await this.getByIntentRef(input.intentRef) : input.medusaCartId ? await this.getByCartId(input.medusaCartId) : null;
    return this.verify(old,model => model.assertPayableGate(input));
  }
}
