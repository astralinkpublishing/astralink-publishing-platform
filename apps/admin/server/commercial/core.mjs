import {BackendHttpError, assertAuthorized} from '../foundation/auth.mjs';
import {appendAuditEventInTransaction, executeIdempotentInTransaction, hashPayloadCanonical} from '../foundation/transactions.mjs';
import {documentId, projectScope, staffOnly} from '../submissions/access.mjs';
import {financeContract} from './agreement-binding.mjs';

export const conflict = message => new BackendHttpError(409,'COMMERCIAL_CONFLICT',message);
export const invalid = message => new BackendHttpError(400,'COMMERCIAL_INPUT',message);
export const missing = name => new BackendHttpError(503,'PROVIDER_UNAVAILABLE',name+' is unavailable.');
export const digest = hashPayloadCanonical;
export const todayIST = date => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(date);
export const get = async (read,path) => (await read(path)).data();

export function integer(value,label,min=0,max=1_000_000_000_000) {
  if (!Number.isSafeInteger(value) || value<min || value>max) throw invalid(label+' is outside the allowed range.');
  return value;
}

export function dateOnly(value) {
  if (typeof value!=='string' || !/^\d{4}-\d\d-\d\d$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value) throw invalid('Enter a valid due date.');
  return value;
}

export async function scope(read,actor,id,role,authorAllowed=false) {
  if (!authorAllowed || actor.role!=='author') {
    staffOnly(actor);
    assertAuthorized(actor,role);
  }
  // Existing finance and bookstore capabilities can operate across projects.
  if (actor.role==='author') return projectScope(read,actor,id,role);
  const project=await get(read,'projects/'+documentId(id));
  if (!project || (project.state==='pending_payment'&&(project.financeOnly!==true||role!=='finance:manage'))) throw conflict('Project unavailable.');
  return {...project,id,authorId:documentId(project.authorId)};
}

export async function executedContract(read,project,{financeOnly=false}={}) {
  const evidence=await get(read,'ppms_trusted_completion_evidence/'+project.id);
  const signed=await financeContract(read,project);
  const contract=evidence?.contract??(financeOnly?signed:null);
  if(signed&&evidence?.contract&&(signed.id!==contract.id||signed.revision!==contract.revision||signed.amountMinor!==contract.amountMinor||signed.paymentSource!==contract.paymentSource))throw conflict('Production contract conflicts with the signed financial agreement.');
  if (!contract || contract.executed!==true || contract.projectId!==project.id ||
      contract.authorId!==project.authorId || contract.bookId!==project.bookId ||
      !contract.id || !/^[a-f0-9]{64}$/.test(contract.revision ?? '') || !Number.isFinite(Date.parse(contract.executedAt))) {
    throw conflict('Verified executed project agreement required.');
  }
  return signed&&financeOnly?{...contract,paymentSchedule:signed.paymentSchedule}:contract;
}

export async function change(tx,actor,scope,idempotencyKey,input,nowIso,execute) {
  const {result}=await executeIdempotentInTransaction({
    tx,scope:'commercial:'+scope,idempotencyKey,payloadHash:digest(input),nowIso,actorUid:actor.uid,execute,
  });
  return result;
}

export function audit(tx,actor,id,action,occurredAt,metadata) {
  appendAuditEventInTransaction(tx,{collection:'commercial_audit_logs',entityType:'commercial',entityId:id,
    action,actor,occurredAt,metadata});
}

export function provider(adapters, name, method) {
  if (adapters?.[name]?.configured!==true || typeof adapters[name][method]!=='function') throw missing(name);
  return async (...args) => {
    try {return await adapters[name][method](...args);}
    catch {throw missing(name);}
  };
}
