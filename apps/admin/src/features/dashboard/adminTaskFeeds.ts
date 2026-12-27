import { useEffect, useMemo, useState } from 'react';
import type { CommercialDashboard, CommercialOperationsAdapter } from '../../backend/commercialOperations';
import { publishingApiUrl } from '../../backend/publishingOperations';
import type { OperationsDashboard, PublishingOperationsAdapter } from '../../backend/publishingOperations';
import { ConnectedPublishingRequestAdapter } from '../../backend/repositories';
import type { PublishingRequestDocumentV1 } from '../../backend/contracts';
import type { CommercialState } from '../commercial/types';
import { derivePpmsWorkQueue } from './workQueue';
import type { PpmsSnapshot, PpmsWorkItem } from './workQueue';

export const taskModules = ['authors','agreements','projects','books','royalties','finance','support'] as const;
export type TaskModule = typeof taskModules[number];
export type Item = { id: string; title: string; detail: string; urgent?: boolean; href?: string };
export type Feed = { state: 'loading' | 'unavailable' | 'ready' | 'partial'; items: Item[] };
export type AdminTaskFeeds = Record<TaskModule, Feed>;
const unavailable = (): Feed => ({state:'unavailable',items:[]});
const pending = (): Feed => ({state:'loading',items:[]});
export function taskCount(feed: Feed) {
  return feed.state==='ready'||feed.state==='partial' ? String(feed.items.length)+(feed.state==='partial'?'+':'') : null;
}
export function summarizeTaskFeeds(feeds: AdminTaskFeeds) {
  const list=Object.values(feeds);
  const items=list.reduce((n,f)=>n+f.items.length,0);
  return {items,complete:list.every(f=>f.state==='ready'),loading:list.some(f=>f.state==='loading')};
}

function unique(items: Item[]) {
  return [...new Map(items.map(item => [item.id, item])).values()].sort((a,b)=>Number(Boolean(b.urgent))-Number(Boolean(a.urgent)));
}

function isCopyItem(item: PpmsWorkItem) {
  return item.id.startsWith('copies:') || item.id.startsWith('shipment:');
}

function queueItems(queue: PpmsWorkItem[]) {
  return queue.map(item=>({id:item.id,title:item.title,detail:item.detail,href:'#/'+item.module+'/'+encodeURIComponent(item.record)+(item.tab?'/'+encodeURIComponent(item.tab):''),urgent:item.priority==='urgent'||item.priority==='overdue'}));
}

function liveCommercial(data: CommercialDashboard): Item[] {
  const overdue = new Set(data.overdue.map(item=>item.id));
  const reconciliation = new Set(data.reconciliation.map(item=>item.id));
  const plans = [...new Map([...data.dues,...data.upcoming,...data.overdue,...data.reconciliation].map(item=>[item.id,item])).values()];
  return unique([
    ...plans.map(item=>({
      id:item.id,
      title:overdue.has(item.id)?'Review overdue payment':reconciliation.has(item.id)?'Reconcile payment':'Review publishing dues',
      detail:item.projectId+(item.paymentEnvironment==='sandbox'?' · Test balance':'')+(item.nextDueDate?' · '+item.nextDueDate:''),
      urgent:overdue.has(item.id),
    })),
    ...data.commercialApprovals.map(item=>({id:'approval:'+item.id,title:'Review commercial approval',detail:item.bookTitle})),
  ]);
}

function previewCommercial(commercial: CommercialState | undefined): Item[] {
  return unique((commercial?.paymentPlans ?? []).filter(p=>p.installments.some(i=>i.status!=='paid')||p.reconciliationStatus==='mismatch').map(p=>({id:p.id,title:p.installments.some(i=>i.status==='overdue')?'Review overdue payment':'Review publishing dues',detail:p.projectId,urgent:p.installments.some(i=>i.status==='overdue')})));
}


type Requests = { items: PublishingRequestDocumentV1[]; nextCursor?: string | null };
type Remote = { key: string; commercial: CommercialDashboard | null; operations: OperationsDashboard | null; requests: Requests | null };
type Options = {
  snapshot: PpmsSnapshot; now: Date; enabled: boolean; connected: boolean; loading: boolean; error: string;
  sessionKey: string; routeKey: string; commercial: CommercialState; commercialApi: CommercialOperationsAdapter;
  publishingApi: PublishingOperationsAdapter; getBearerToken: () => Promise<string | null>;
};

function liveProjectItems(data: OperationsDashboard): Item[] {
  const overdue = new Set(data.overdue.map(t=>t.id));
  return unique([...data.open,...data.pendingManuscripts,...data.reviewQueue,...data.pendingAuthorApprovals,...data.overdue,...data.upcoming].map(t=>{
    const tab=t.sourceKind==='cover_brief'||t.kind==='author_proof'?'proofs':t.sourceKind==='milestone'?'tasks':'files';
    return {id:'operation:'+t.id,title:(t.sourceKind==='milestone'?t.kind:t.sourceKind).replaceAll('_',' '),detail:t.projectId+' · '+t.state.replaceAll('_',' '),urgent:overdue.has(t.id)||t.priority==='high',href:'#/projects/'+encodeURIComponent(t.projectId)+'/'+tab};
  }));
}

function requestItems(data: Requests): Item[] {
  return data.items.filter(r=>!['cancelled','rejected','signed','verified_execution','author_activation','awaiting_payment'].includes(r.stage))
    .map(r=>({id:'request:'+r.id,title:r.stage==='request_received'?'Review publishing request':r.stage.replaceAll('_',' '),detail:r.bookTitle,href:'#/agreements'}));
}

export function useAdminTaskFeeds({snapshot,now,enabled,connected,loading,error,sessionKey,routeKey,commercial,commercialApi,publishingApi,getBearerToken}:Options): AdminTaskFeeds {
  const [remote,setRemote]=useState<Remote|null>(null);
  const [settledKey,setSettledKey]=useState<string|null>(null);
  const queue=useMemo(()=>derivePpmsWorkQueue(snapshot,now),[snapshot,now]);
  const requestApi=useMemo(()=>new ConnectedPublishingRequestAdapter({apiBaseUrl:publishingApiUrl(),getBearerToken}),[getBearerToken]);
  useEffect(()=>{
    if(!enabled||!connected||loading) return;
    let active=true;
    let running=false;
    const load=async()=>{
      if(running||document.visibilityState==='hidden') return;
      running=true;
      try {
        const [c,p,r]=await Promise.allSettled([
          commercialApi.configured?commercialApi.dashboard():Promise.reject(new Error('Unavailable')),
          publishingApi.configured?publishingApi.dashboard():Promise.reject(new Error('Unavailable')),
          requestApi.isConfigured?requestApi.list(null,{limit:50}):Promise.reject(new Error('Unavailable')),
        ]);
        if(active)setRemote({key:sessionKey,commercial:c.status==='fulfilled'?c.value:null,operations:p.status==='fulfilled'?p.value:null,requests:r.status==='fulfilled'?r.value:null});
      } finally {running=false;}
    };
    void load();
    const timer=window.setInterval(()=>void load(),60000);
    const onVisible=()=>{if(document.visibilityState==='visible')void load();};
    document.addEventListener('visibilitychange',onVisible);
    return ()=>{active=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);};
  },[enabled,connected,loading,sessionKey,routeKey,commercialApi,publishingApi,requestApi]);
  useEffect(()=>{if(enabled&&!loading)setSettledKey(sessionKey);},[enabled,loading,sessionKey]);

  function feed(id: TaskModule): Feed {
    if(!enabled)return unavailable();
    if(loading||settledKey!==sessionKey)return pending();
    if(error)return unavailable();
    if(id==='finance'){
      if(!connected)return snapshot.demo?{state:'ready',items:previewCommercial(commercial)}:unavailable();
      if(!remote||remote.key!==sessionKey)return pending();
      if(!remote.commercial)return unavailable();
      return {state:remote.commercial.truncated?'partial':'ready',items:liveCommercial(remote.commercial)};
    }
    const base=queue.filter(item=>item.module===id&&(id!=='books'||!isCopyItem(item)));
    if(connected&&id==='projects'){
      if(!remote||remote.key!==sessionKey)return pending();
      if(!remote.operations)return {state:'partial',items:queueItems(base)};
      const remaining=base.filter(item=>!['task:','proof:','manuscript:'].some(prefix=>item.id.startsWith(prefix)));
      return {state:remote.operations.truncated?'partial':'ready',items:unique([...queueItems(remaining),...liveProjectItems(remote.operations)])};
    }
    if(connected&&id==='agreements'){
      if(!remote||remote.key!==sessionKey)return pending();
      if(!remote.requests)return {state:'partial',items:queueItems(base)};
      return {state:remote.requests.nextCursor?'partial':'ready',items:unique([...queueItems(base.filter(item=>!item.id.startsWith('agreement:'))),...requestItems(remote.requests)])};
    }
    return {state:'ready',items:queueItems(base)};
  }
  return Object.fromEntries(taskModules.map(id=>[id,feed(id)])) as AdminTaskFeeds;
}
