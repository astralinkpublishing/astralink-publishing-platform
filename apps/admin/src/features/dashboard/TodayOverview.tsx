import { useState } from 'react';
import { ArrowUpRight, BookOpen, CheckCircle2, FileSignature, FolderKanban, Headphones, IndianRupee, Users, Wallet, ChevronDown } from 'lucide-react';
import { getTimeBasedGreeting } from '../portal/authorAccountModel';
import { cn } from '@/lib/utils';
import type { AdminTaskFeeds } from './adminTaskFeeds';

const modules = [
  { id: 'authors', title: 'Authors', icon: Users, href: '#/authors' },
  { id: 'agreements', title: 'Agreements', icon: FileSignature, href: '#/agreements' },
  { id: 'projects', title: 'Projects', icon: FolderKanban, href: '#/projects' },
  { id: 'books', title: 'Books', icon: BookOpen, href: '#/books' },
  { id: 'royalties', title: 'Royalties', icon: Wallet, href: '#/royalties' },
  { id: 'finance', title: 'Finance', icon: IndianRupee, href: '#/finance/receivables' },
  { id: 'support', title: 'Support', icon: Headphones, href: '#/support' },
] as const;

function greetingIcon(hour: number) {
  const morning = hour >= 5 && hour < 12;
  const night = hour < 5 || hour >= 21;
  const afternoon = hour >= 12 && hour < 17;
  return (
    <svg viewBox="0 0 48 48" className="size-9 shrink-0 sm:size-10" aria-hidden="true" focusable="false">
      {night ? <><path d="M28 4a19 19 0 1 0 16 31A19 19 0 0 1 28 4Z" fill="#0A2A66"/><path d="m39 5 2 6 6 2-6 2-2 6-2-6-6-2 6-2Z" fill="#E99E65"/></> :
        afternoon ? <><circle cx="24" cy="24" r="11" fill="#CE6C2F"/>{Array.from({length:8},(_,i)=><path key={i} d="M24 4v5" transform={'rotate('+i*45+' 24 24)'} stroke="#E99E65" strokeWidth="2.5" strokeLinecap="round"/>)}</> :
        <><path d="M11 30a13 13 0 0 1 26 0Z" fill={morning?'#E99E65':'#CE6C2F'}/>{[-75,-45,-15,15,45,75].map(a=><path key={a} d="M24 8v5" transform={'rotate('+a+' 24 30)'} stroke={morning?'#CE6C2F':'#AD5528'} strokeWidth="2" strokeLinecap="round"/>)}<path d="M4 32h40M10 38h28M17 43h14" stroke={morning?'#CE6C2F':'#53647C'} strokeWidth="2" strokeLinecap="round"/></>}
    </svg>
  );
}

export default function TodayOverview({now,name,feeds}:{now:Date;name:string;feeds:AdminTaskFeeds}) {
  const [hovered,setHovered]=useState<string|null>(null);
  const [expanded,setExpanded]=useState<string|null>(null);
  return (
    <section aria-label="Today overview" className="mx-auto w-full max-w-[1440px] space-y-7 pb-10">
      <div className="flex flex-col items-center px-3 pt-5 pb-1 text-center sm:pt-7 sm:pb-3">
        <h1 className="flex flex-wrap items-center justify-center gap-3 text-[28px] font-medium tracking-[-0.035em] text-[var(--ds-navy)] md:text-[34px]">
          {greetingIcon(now.getHours())}
          <span className="break-words">{getTimeBasedGreeting(name,now)}</span>
        </h1>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {modules.map(module=>{
          const Icon=module.icon;
          const {state,items}=feeds[module.id];
          const available=state==='ready'||state==='partial';
          const clear=state==='ready'&&items.length===0;
          const urgent=items.some(item=>item.urgent);
          const reveal=hovered===module.id||expanded===module.id;
          const tone=urgent?'bg-[var(--ds-danger-bg)] text-[var(--ds-danger-text)]':items.length?'bg-[var(--ds-warning-bg)] text-[var(--ds-warning-text)]':clear?'bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]':'bg-[var(--ds-surface-subtle)] text-[var(--ds-text-muted)]';
          const accent=urgent?'bg-[var(--ds-danger-text)]':items.length?'bg-[var(--ds-warning-text)]':clear?'bg-[var(--ds-success-text)]':'bg-[var(--ds-border-strong)]';
          const status=state==='loading'?'Loading…':state==='unavailable'?'Data unavailable':state==='partial'?'Partial records':clear?'All caught up':urgent?'Needs attention':'Pending tasks';
          const count=state==='partial'?items.length+'+':String(items.length);
          const dismiss=()=>{setHovered(current=>current===module.id?null:current);setExpanded(current=>current===module.id?null:current);};
          return (
            <article key={module.id}
              className="relative h-[210px] min-w-0 overflow-hidden rounded-[18px] border border-[var(--ds-border)] bg-[var(--ds-surface)] shadow-sm transition-shadow hover:shadow-md focus-within:ring-2 focus-within:ring-[var(--ds-focus-ring)] sm:h-[246px]"
              onPointerEnter={e=>{if(e.pointerType==='mouse')setHovered(module.id);}}
              onPointerLeave={()=>setHovered(current=>current===module.id?null:current)}
              onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setExpanded(current=>current===module.id?null:current);}}
              onKeyDown={e=>{if(e.key==='Escape'){dismiss();e.currentTarget.querySelector<HTMLButtonElement>('[data-tile-front]')?.focus();}}}>
              <div className={cn('absolute inset-0 z-10 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',reveal?'-translate-y-full pointer-events-none':'translate-y-0')}>
                <button data-tile-front type="button" aria-expanded={reveal} aria-controls={'today-tile-'+module.id}
                  aria-label={module.title+', '+(available?count+' pending tasks':status)+'. Show tasks'}
                  onClick={()=>{setHovered(null);setExpanded(current=>current===module.id?null:module.id);}}
                  className="ds-focusable flex h-full w-full flex-col items-start justify-between bg-[var(--ds-surface)] p-4 text-left sm:p-6">
                  <div className="flex w-full items-start justify-between gap-2">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-[var(--ds-navy-tint)] text-[var(--ds-navy)] sm:size-14"><Icon className="size-6 sm:size-7" aria-hidden="true"/></span>
                    {available&&<span className={cn('inline-flex min-w-7 shrink-0 items-center justify-center rounded-full px-2.5 py-1 text-[13px] font-semibold tabular-nums',tone)}>{count}</span>}
                  </div>
                  <div className="w-full space-y-2">
                    <span className="block break-words text-[16px] font-semibold tracking-[-0.025em] text-[var(--ds-text)] sm:text-[20px]">{module.title}</span>
                    <span className={cn('inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium sm:text-[12px]',tone)}>
                      {clear&&<CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true"/>}{status}
                    </span>
                  </div>
                </button>
              </div>
              <div id={'today-tile-'+module.id} aria-hidden={!reveal}
                className={cn('absolute inset-0 flex flex-col bg-[var(--ds-surface)] p-3.5 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none sm:p-5',reveal?'translate-y-0':'translate-y-full pointer-events-none')}>
                <div className="mb-2 flex items-center justify-between gap-1.5 border-b border-[var(--ds-border-subtle)] pb-2">
                  <span className="min-w-0 truncate text-[13px] font-semibold text-[var(--ds-text)] sm:text-[15px]">{module.title}</span>
                  <button type="button" tabIndex={reveal?0:-1} aria-label={'Hide '+module.title+' tasks'} onClick={()=>{dismiss();}} className="ds-focusable rounded-md p-1 text-[var(--ds-text-muted)]"><ChevronDown className="size-4" aria-hidden="true"/></button>
                </div>
                <div className="min-h-0 flex-1 space-y-2 overflow-hidden">
                  {items.length?items.slice(0,3).map(item=><a key={item.id} tabIndex={reveal?0:-1} href={item.href??module.href} className="ds-focusable flex items-start gap-2 rounded-md text-left hover:text-[var(--ds-navy)]" title={item.title+' · '+item.detail}>
                    <span className={cn('mt-1.5 size-1.5 shrink-0 rounded-full',item.urgent?'bg-[var(--ds-danger-text)]':accent)}/>
                    <span className="min-w-0 flex-1"><span className="block truncate text-[12px] font-medium text-[var(--ds-text)]">{item.title}</span><span className="block truncate text-[10px] text-[var(--ds-text-muted)] sm:text-[11px]">{item.detail}</span></span>
                  </a>):<div className={cn('flex items-center gap-2 pt-3 text-[12px] font-medium',clear?'text-[var(--ds-success-text)]':'text-[var(--ds-text-muted)]')}>{clear&&<CheckCircle2 className="size-4" aria-hidden="true"/>}{status}</div>}
                  {items.length>3&&<p className="text-[10px] font-medium text-[var(--ds-text-muted)]">+{items.length-3} more{state==='partial'?' (partial)':''}</p>}
                </div>
                <a tabIndex={reveal?0:-1} href={module.href} aria-label={'Open '+module.title} className="ds-focusable mt-1 flex shrink-0 items-center justify-between gap-2 border-t border-[var(--ds-border-subtle)] pt-2 text-[11px] font-medium text-[var(--ds-navy)] sm:text-[12px]">
                  Open {module.title} <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true"/>
                </a>
              </div>
              <span aria-hidden="true" className={cn('pointer-events-none absolute inset-x-0 bottom-0 z-20 h-1',accent)}/>
            </article>
          );
        })}
      </div>
    </section>
  );
}
