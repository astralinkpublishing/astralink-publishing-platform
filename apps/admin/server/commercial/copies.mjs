import {randomUUID} from 'node:crypto';
import {assertExpectedRevision} from '../foundation/transactions.mjs';
import {boundedText, documentId, readPage} from '../submissions/access.mjs';
import {audit, change, conflict, digest, executedContract, get, integer, invalid, provider, scope} from './core.mjs';

const staff='bookstore:manage';
const orderPath=id=>'author_copy_orders/'+id;
const rulePath=(id,edition)=>'author_copy_pricing/'+digest([id,edition]);
const refunded = status=>['refunded','partially_refunded'].includes(status);
const refundablePaise = order => (order.paidQuantity-Math.max(0,order.dispatched-order.complimentaryQuantity))*order.approvedUnitPricePaise;
const allocationPath=(id,edition)=>'author_copy_entitlements/'+digest([id,edition]);

function editionFor(contract,id) {
  const matches=(contract.editions??[]).filter(row=>row?.id===id);
  const edition=matches[0];
  if (matches.length!==1 || !['paperback','hardcover'].includes(edition?.format) || edition.print!==true) throw invalid('Choose a contracted print edition.');
  integer(edition.authorCopies,'Complimentary entitlement',0,100_000);
  return edition;
}

function confirmedEntitlement(ledger,eligible) {
  const used=ledger?.allocated??0;
  if (used>eligible) throw conflict('The executed entitlement has changed and requires reconciliation.');
  return {included:eligible,allocated:used,remaining:eligible-used};
}

function projectOrder(order) {
  const {id,projectId,editionId,format,complimentaryQuantity,paidQuantity,totalQuantity,approvedUnitPricePaise,
    totalPaise,status,paymentStatus,createdAt,revision,allocated,packed,dispatched,delivered,cancelled}=order;
  return {id,projectId,editionId,format,complimentaryQuantity,paidQuantity,totalQuantity,approvedUnitPricePaise,
    totalPaise,status,paymentStatus,createdAt,revision,allocated,packed,dispatched,delivered,cancelled,
    inventoryPending:Boolean(order.pendingInventory),
    shipments:order.shipments.map(({id,courier,trackingNumber,quantity,at,deliveredAt})=>({id,courier,trackingNumber,quantity,at,deliveredAt})),
    history:order.history.map(({status,at})=>({status,at}))};
}

function appendHistory(order,status,at,actor) {
  return {...order,status,revision:order.revision+1,updatedAt:at,history:[...order.history,{status,at,actorUid:actor.uid}].slice(-100)};
}

function eligibleOrder(order,project) {
  if (!order || order.authorId!==project.authorId || order.projectId!==project.id) throw conflict('Order unavailable.');
  return order;
}

function verifiedInventory(result,command) {
  if (!result || result.provider!=='medusa' || result.idempotencyKey!==command.key ||
      result.authorId!==command.authorId || result.variantId!==command.variantId || result.projectId!==command.projectId ||
      result.editionId!==command.editionId || result.bookId!==command.bookId ||
      result.orderId!==command.orderId || result.operation!==command.operation ||
      result.quantity!==command.quantity || result.confirmed!==true) throw conflict('Medusa did not confirm the requested inventory operation.');
  return boundedText(result.reference,160,true);
}

export function createCopiesService({db,financialProviders,clock=()=>new Date()}) {
  const now=()=>new Date(clock()).toISOString();
  const readOrder=async(read,project,id)=>eligibleOrder(await get(read,orderPath(documentId(id))),project);

  async function catalog(actor,id) {
    const project=await scope(db.getDoc,actor,id,staff,true);
    const contract=await executedContract(db.getDoc,project);
    const editions=(contract.editions??[]).filter(e=>e?.print===true&&['paperback','hardcover'].includes(e.format));
    if (editions.length>30) throw conflict('Edition limit exceeded.');
    return Promise.all(editions.map(async e=>{
      const editionId=documentId(e.id);
      const [rule,ledger]=await Promise.all([
        get(db.getDoc,rulePath(id,editionId)),get(db.getDoc,allocationPath(id,editionId)),
      ]);
      return {editionId,format:e.format,...confirmedEntitlement(ledger,editionFor(contract,editionId).authorCopies),
        unitPricePaise:rule?.authorId===project.authorId?rule.unitPricePaise:null,
        ...(actor.role==='author'?{}:{pricingRevision:rule?.revision??null,variantId:rule?.variantId??null})};
    }));
  }

  async function pricing(actor,id,input,key) {
    const editionId=documentId(input.editionId);
    const unitPricePaise=integer(input.unitPricePaise,'Private unit price',1,100_000_000);
    const variantId=boundedText(input.variantId,128,true);
    const at=now();
    return db.runTransaction(async tx=>{
      const project=await scope(tx.get,actor,id,staff);
      return change(tx,actor,id+':pricing',key,input,at,async()=>{
        const contract=await executedContract(tx.get,project);
        const edition=editionFor(contract,editionId);
        // A server-maintained PPMS edition binding is authoritative over an entered variant.
        if (edition.medusaVariantId && edition.medusaVariantId!==variantId) throw conflict('Variant does not match the contracted edition.');
        const path=rulePath(id,editionId);
        const existing=await get(tx.get,path);
        if (existing) assertExpectedRevision(existing.revision,input.expectedRevision,'Copy pricing');
        else if (input.expectedRevision!=null) throw conflict('No pricing exists.');
        const rule={id:path.split('/').at(-1),projectId:id,authorId:project.authorId,bookId:project.bookId,editionId,
          unitPricePaise,variantId,privateToAuthorOnly:true,currency:'INR',revision:(existing?.revision??0)+1,updatedAt:at};
        tx.set(path,rule);
        tx.create(path+'/revisions/'+rule.revision,rule);
        audit(tx,actor,rule.id,'copy_pricing.revised',at,{projectId:id,editionId,revision:rule.revision});
        return rule;
      });
    });
  }

  async function request(actor,id,input,key) {
    const editionId=documentId(input.editionId);
    const complimentaryQuantity=integer(input.complimentaryQuantity??0,'Complimentary quantity',0,1000);
    const paidQuantity=integer(input.paidQuantity??0,'Paid quantity',0,1000);
    const totalQuantity=integer(complimentaryQuantity+paidQuantity,'Quantity',1,1000);
    const deliveryAddress=boundedText(input.deliveryAddress,800,true);
    const orderId='COPY-'+randomUUID();
    const at=now();
    return db.runTransaction(async tx=>{
      const project=await scope(tx.get,actor,id,staff,true);
      return change(tx,actor,id+':request',key,{editionId,complimentaryQuantity,paidQuantity,deliveryAddress},at,async()=>{
        const [contract,rule,ledger]=await Promise.all([executedContract(tx.get,project),get(tx.get,rulePath(id,editionId)),get(tx.get,allocationPath(id,editionId))]);
        const edition=editionFor(contract,editionId);
        if (complimentaryQuantity>confirmedEntitlement(ledger,edition.authorCopies).remaining) throw conflict('Requested copies exceed the remaining entitlement.');
        if (paidQuantity && (!rule || rule.authorId!==project.authorId)) throw conflict('Private edition pricing is unavailable.');
        const unit=rule?.authorId===project.authorId ? rule.unitPricePaise : 0;
        const variantId=edition.medusaVariantId??rule?.variantId??null;
        const order={id:orderId,orderKind:'author_copy',projectId:id,authorId:project.authorId,bookId:project.bookId,editionId,format:edition.format,
          currency:'INR',totalQuantity,complimentaryQuantity,paidQuantity,approvedUnitPricePaise:unit,totalPaise:paidQuantity*unit,
          approvedAgreementId:contract.id,agreementRevision:contract.revision,variantId,deliveryAddress,
          ...(project.isInternalTestRecord===true?{isInternalTestRecord:true,excludeFromCommercialReporting:true}:{}),
          status:'received',revision:1,paymentStatus:paidQuantity?'pending':'not_applicable',allocated:0,packed:0,dispatched:0,delivered:0,cancelled:0,
          shipments:[],inventoryReferences:[],history:[{status:'received',at,actorUid:actor.uid}],createdAt:at,updatedAt:at};
        tx.create(orderPath(orderId),order);
        audit(tx,actor,orderId,'author_copy.requested',at,{projectId:id,editionId,totalQuantity});
        return projectOrder(order);
      });
    });
  }

  async function list(actor,id,page) {
    const project=await scope(db.getDoc,actor,id,staff,true);
    const data=await readPage(db,'author_copy_orders',{projectId:id,authorId:project.authorId},page);
    return {...data,items:data.items.map(order=>({...projectOrder(order),
      ...(actor.role==='author'?{}:{deliveryAddress:order.deliveryAddress})}))};
  }

  async function verifyPaid(actor,id,orderId,input,key) {
    const project=await scope(db.getDoc,actor,id,'finance:manage');
    const order=await readOrder(db.getDoc,project,orderId);
    const reference=boundedText(input.reference,160,true);
    const verified=await provider(financialProviders,'zohoPayments','getPayment')({projectId:id,authorId:project.authorId,orderId,reference});
    if (!verified || verified.provider!=='zoho_payments' || verified.id!==reference || verified.projectId!==id ||
        verified.authorId!==project.authorId || verified.orderId!==orderId || verified.currency!=='INR' ||
        verified.status!=='captured' || verified.disputed!==false || verified.refundedMinor!==0 ||
        verified.capturedMinor!==order.totalPaise || !order.totalPaise) throw conflict('Zoho capture does not match the copy order.');
    const at=now();
    return db.runTransaction(async tx=>{
      const target=await scope(tx.get,actor,id,'finance:manage');
      return change(tx,actor,orderId+':verify',key,{reference,revision:input.expectedRevision},at,async()=>{
        const receiptId=digest(['zoho_payments',reference.toLowerCase()]);
        const [current,contract,receipt]=await Promise.all([
          readOrder(tx.get,target,orderId),executedContract(tx.get,target),get(tx.get,'payment_records/'+receiptId),
        ]);
        assertExpectedRevision(current.revision,input.expectedRevision,'Author copy order');
        if (receipt || current.status!=='awaiting_payment' || contract.revision!==current.agreementRevision ||
            !contract.zohoAccountId || verified.accountId!==contract.zohoAccountId) throw conflict('Copy payment cannot be applied.');
        const next=appendHistory({...current,paymentStatus:'verified',gatewayPaymentId:reference},'confirmed',at,actor);
        tx.create('payment_records/'+receiptId,{id:receiptId,orderId,projectId:id,authorId:target.authorId,
          orderKind:'author_copy',amountPaise:current.totalPaise,currency:'INR',status:'verified',method:'zoho_payments',
          isGatewayVerified:true,reference,recordedAt:at,recordedBy:actor.uid});
        tx.set(orderPath(orderId),next);
        audit(tx,actor,orderId,'author_copy.payment_verified',at,{projectId:id,receiptId});
        return projectOrder(next);
      });
    });
  }

  async function workflow(actor,id,orderId,input,key) {
    const action=input.action;
    if (action==='resume_inventory') {
      const project=await scope(db.getDoc,actor,id,staff);
      const order=await readOrder(db.getDoc,project,orderId);
      if (!order.pendingInventory) throw conflict('No inventory confirmation is pending.');
      const operation=await get(db.getDoc,'author_copy_inventory_operations/'+order.pendingInventory);
      if (operation?.command?.orderId!==orderId || operation.command.projectId!==id) throw conflict('Pending inventory operation unavailable.');
      return finishInventory(actor,id,orderId,operation,provider(financialProviders,'medusa','applyAuthorCopyInventory'));
    }
    if (['allocate','release','reconcile','dispatch'].includes(action)) return inventory(actor,id,orderId,input,key);
    const at=now();
    return db.runTransaction(async tx=>{
      const project=await scope(tx.get,actor,id,staff);
      return change(tx,actor,orderId+':workflow',key,input,at,async()=>{
        const current=await readOrder(tx.get,project,orderId);
        assertExpectedRevision(current.revision,input.expectedRevision,'Author copy order');
        if ((refunded(current.paymentStatus) && !['cancel','deliver'].includes(action)) || current.pendingInventory || ['cancelled','delivered'].includes(current.status)) throw conflict('Order is closed or awaiting Medusa reconciliation.');
        let next=current;
        let status;
        if (action==='approve' && current.status==='received') {
          status=current.paidQuantity?'awaiting_payment':'confirmed';
        } else if (action==='queue_print' && current.status==='confirmed') {
          status='printing_or_allocation';
        } else if (action==='pack' && ['printing_or_allocation','packed','dispatched'].includes(current.status)) {
          const quantity=integer(input.quantity,'Packing quantity',1,current.allocated-current.packed);
          next={...current,packed:current.packed+quantity};
          status=current.dispatched?'dispatched':'packed';
        } else if (action==='deliver' && current.status==='dispatched') {
          const shipment=current.shipments.find(s=>s.id===input.shipmentId && !s.deliveredAt);
          if (!shipment) throw conflict('Shipment unavailable for delivery confirmation.');
          const delivered=current.delivered+shipment.quantity;
          next={...current,delivered,shipments:current.shipments.map(s=>s.id===shipment.id?{...s,deliveredAt:at}:s)};
          status=delivered+current.cancelled===current.totalQuantity?'delivered':'dispatched';
        } else if (action==='cancel' && current.status!=='awaiting_payment' && current.allocated===current.dispatched && current.paymentStatus!=='verified') {
          next={...current,cancelled:current.totalQuantity-current.dispatched};
          status=!current.dispatched?'cancelled':current.delivered===current.dispatched?'delivered':'dispatched';
        } else throw conflict('This order cannot make the requested transition.');
        const result=appendHistory(next,status,at,actor);
        tx.set(orderPath(orderId),result);
        audit(tx,actor,orderId,'author_copy.'+action,at,{projectId:id,status});
        return projectOrder(result);
      });
    });
  }

  async function inventory(actor,id,orderId,input,key) {
    if (typeof key!=='string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(key)) throw invalid('A valid idempotency key is required.');
    await scope(db.getDoc,actor,id,staff);
    const operate=provider(financialProviders,'medusa','applyAuthorCopyInventory');
    const at=now();
    const requestHash=digest(input);
    const operationId=digest([orderId,actor.uid,key]);
    const operationPath='author_copy_inventory_operations/'+operationId;
    // Hold the entitlement before Medusa is called. A lost response is retried with the same operation ID.
    const prepared=await db.runTransaction(async tx=>{
      const project=await scope(tx.get,actor,id,staff);
      const [order,operation]=await Promise.all([readOrder(tx.get,project,orderId),get(tx.get,operationPath)]);
      if (operation) {
        if (operation.requestHash!==requestHash) throw conflict('Idempotency payload mismatch.');
        return operation;
      }
      assertExpectedRevision(order.revision,input.expectedRevision,'Author copy order');
      if ((refunded(order.paymentStatus) && input.action==='allocate') || order.pendingInventory || !order.variantId || ['cancelled','delivered','received','awaiting_payment'].includes(order.status)) {
        throw conflict('Approve and pay for the order before changing inventory.');
      }
      const contract=await executedContract(tx.get,project);
      if (contract.id!==order.approvedAgreementId || contract.revision!==order.agreementRevision) throw conflict('The approved agreement has changed.');
      const edition=editionFor(contract,order.editionId);
      const ledgerPath=allocationPath(id,order.editionId);
      const ledger=await get(tx.get,ledgerPath);
      const reserved=confirmedEntitlement(ledger,edition.authorCopies);
      const action=input.action;
      const quantity=action==='allocate' ? integer(input.quantity,'Quantity to reserve',1,order.totalQuantity-order.allocated-order.cancelled) :
        action==='release' ? integer(input.quantity,'Quantity to release',1,order.allocated-order.dispatched) :
        action==='dispatch' ? integer(input.quantity,'Dispatch quantity',1,order.packed-order.dispatched) : order.allocated;
      const shipment=action==='dispatch' ? {id:'SHIP-'+operationId.slice(0,32),courier:boundedText(input.courier,100,true),
        trackingNumber:boundedText(input.trackingNumber,120,true),quantity,at,deliveredAt:null} : null;
      if (shipment && (refunded(order.paymentStatus) || order.shipments.length>=50 ||
          order.shipments.some(item=>item.trackingNumber===shipment.trackingNumber))) throw conflict('Shipment is unavailable or tracking was already recorded.');
      if (action==='release' && order.paymentStatus==='verified') throw conflict('Verified paid copies require trusted refund reconciliation before cancellation.');
      const held=action==='allocate' ? Math.min(quantity,Math.max(order.complimentaryQuantity-order.allocated,0)) : 0;
      if (held>reserved.remaining) throw conflict('The complimentary entitlement has already been allocated.');
      const released=action==='release' ? Math.max(0,Math.min(order.allocated,order.complimentaryQuantity)-Math.min(order.allocated-quantity,order.complimentaryQuantity)) : 0;
      const command={key:operationId,operation:action,orderId,projectId:id,authorId:project.authorId,
        variantId:order.variantId,bookId:order.bookId,editionId:order.editionId,quantity,reservationReferences:order.inventoryReferences.map(ref=>ref.reference)};
      const next={id:operationId,requestHash,command,held,released,ledgerPath,shipment,status:'pending',at};
      tx.create(operationPath,next);
      if (held) tx.set(ledgerPath,{projectId:id,editionId:order.editionId,allocated:reserved.allocated+held});
      tx.set(orderPath(orderId),{...order,pendingInventory:operationId,revision:order.revision+1});
      audit(tx,actor,orderId,'author_copy.inventory_pending',at,{operationId,action,quantity});
      return next;
    });
    return finishInventory(actor,id,orderId,prepared,operate);
  }

  async function finishInventory(actor,id,orderId,prepared,operate) {
    if (prepared.status==='complete') return prepared.result;
    const operationId=prepared.id;
    const operationPath='author_copy_inventory_operations/'+operationId;
    const at=now();
    const response=await operate(prepared.command);
    const refusal=response?.confirmed===false && response?.terminal===true && response?.provider==='medusa' &&
      response.idempotencyKey===prepared.command.key && response.orderId===prepared.command.orderId &&
      response.authorId===prepared.command.authorId && response.variantId===prepared.command.variantId &&
      response.projectId===prepared.command.projectId && response.bookId===prepared.command.bookId && response.editionId===prepared.command.editionId &&
      response.operation===prepared.command.operation && response.quantity===prepared.command.quantity;
    const reference=refusal?null:verifiedInventory(response,prepared.command);
    const result=await db.runTransaction(async tx=>{
      const project=await scope(tx.get,actor,id,staff);
      const [order,operation,ledger]=await Promise.all([readOrder(tx.get,project,orderId),get(tx.get,operationPath),get(tx.get,prepared.ledgerPath)]);
      if (operation?.status==='complete') return operation.result;
      if (order.pendingInventory!==operationId) throw conflict('Inventory operation needs reconciliation.');
      const {operation:action,quantity}=prepared.command;
      const allocated=order.allocated+(refusal?0:action==='allocate'?quantity:action==='release'?-quantity:0);
      const cancelled=order.cancelled+(action==='release'&&!refusal?quantity:0);
      const packed=action==='release'&&!refusal?Math.min(order.packed,allocated):order.packed;
      const shipment=!refusal?prepared.shipment:null;
      const dispatched=order.dispatched+(shipment?.quantity??0);
      const status=refusal||action==='reconcile'?order.status:cancelled===order.totalQuantity?'cancelled':
        order.delivered+cancelled===order.totalQuantity?'delivered':dispatched?'dispatched':refunded(order.paymentStatus)?'refunded':packed?'packed':'printing_or_allocation';
      const next=appendHistory({...order,allocated,cancelled,packed,dispatched,pendingInventory:null,
        shipments:shipment?[...order.shipments,shipment]:order.shipments,
        inventoryReferences:reference?[...order.inventoryReferences,{action,reference,quantity}]:order.inventoryReferences},status,at,actor);
      const reduction=refusal?prepared.held:prepared.released;
      if (reduction) tx.set(prepared.ledgerPath,{...ledger,allocated:ledger.allocated-reduction});
      const projection={...projectOrder(next),inventoryRejected:refusal};
      tx.set(orderPath(orderId),next);
      tx.set(operationPath,{...operation,status:'complete',result:projection});
      audit(tx,actor,orderId,'author_copy.inventory_'+(refusal?'refused':'reconciled'),at,{action,operationId,quantity});
      return projection;
    });
    return result;
  }

  async function recordRefund(actor,id,orderId,input,key) {
    const project=await scope(db.getDoc,actor,id,'finance:manage');
    const order=await readOrder(db.getDoc,project,orderId);
    const reference=boundedText(input.reference,160,true);
    const refund=await provider(financialProviders,'zohoPayments','getRefund')({projectId:id,authorId:project.authorId,orderId,reference});
    if (refund?.provider!=='zoho_payments' || refund.id!==reference || refund.projectId!==id ||
        refund.authorId!==project.authorId || refund.orderId!==orderId || refund.currency!=='INR' ||
        refund.status!=='succeeded' || refund.amountMinor!==refundablePaise(order) || !refund.amountMinor) {
      throw conflict('Verified refund must match the undispatched paid copies.');
    }
    const at=now();
    return db.runTransaction(async tx=>{
      const target=await scope(tx.get,actor,id,'finance:manage');
      return change(tx,actor,orderId+':refund',key,{reference,revision:input.expectedRevision},at,async()=>{
        const refundId=digest(['zoho_refund',reference.toLowerCase()]);
        const [current,contract,prior]=await Promise.all([readOrder(tx.get,target,orderId),executedContract(tx.get,target),
          get(tx.get,'payment_records/'+refundId)]);
        assertExpectedRevision(current.revision,input.expectedRevision,'Author copy order');
        if (prior || current.pendingInventory || current.paymentStatus!=='verified' || refund.amountMinor!==refundablePaise(current) ||
            current.gatewayPaymentId!==refund.paymentId || !contract.zohoAccountId || refund.accountId!==contract.zohoAccountId) throw conflict('Refund cannot be applied.');
        const paymentStatus=refund.amountMinor===current.totalPaise?'refunded':'partially_refunded';
        const next=appendHistory({...current,paymentStatus},current.dispatched?'dispatched':'refunded',at,actor);
        tx.create('payment_records/'+refundId,{id:refundId,orderId,projectId:id,authorId:target.authorId,currency:'INR',
          orderKind:'author_copy',status:'refunded',amountPaise:refund.amountMinor,reference,originalPaymentId:refund.paymentId,recordedAt:at});
        tx.set(orderPath(orderId),next);
        audit(tx,actor,orderId,'author_copy.refund_reconciled',at,{refundId,projectId:id});
        return projectOrder(next);
      });
    });
  }

  return {catalog,list,pricing,request,workflow,verifyPaid,recordRefund};
}
