import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  FileSignature,
  FolderKanban,
  Headphones,
  IndianRupee,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import { getTimeBasedGreeting } from '../portal/authorAccountModel';
import { cn } from '@/lib/utils';
import type { AdminTaskFeeds, TaskModule } from './adminTaskFeeds';

const modules: readonly {
  id: TaskModule;
  title: string;
  icon: typeof Users;
  href: string;
  tint: string;
}[] = [
  { id: 'agreements', title: 'Agreements', icon: FileSignature, href: '#/agreements', tint: 'from-[#EEF3FB] to-white' },
  { id: 'projects', title: 'Projects', icon: FolderKanban, href: '#/projects', tint: 'from-[#F1F5FD] to-white' },
  { id: 'authors', title: 'Authors', icon: Users, href: '#/authors', tint: 'from-[#F4F6FB] to-white' },
  { id: 'finance', title: 'Finance', icon: IndianRupee, href: '#/finance/receivables', tint: 'from-[#FDF6F0] to-white' },
  { id: 'royalties', title: 'Royalties', icon: Wallet, href: '#/royalties', tint: 'from-[#F4F8F6] to-white' },
  { id: 'support', title: 'Support', icon: Headphones, href: '#/support', tint: 'from-[#F3F6FB] to-white' },
] as const;

function AnimatedGreetingIcon({ hour }: { hour: number }) {
  const morning = hour >= 5 && hour < 12;
  const afternoon = hour >= 12 && hour < 17;
  const night = hour < 5 || hour >= 21;

  return (
    <span className="group relative inline-flex size-12 shrink-0 items-center justify-center rounded-2xl border border-[#DCE4EF] bg-gradient-to-br from-white to-[#EEF3FB] shadow-sm transition-transform duration-300 hover:scale-110 sm:size-14">
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-0 rounded-2xl opacity-50 blur-md transition-opacity duration-500 group-hover:opacity-90 motion-reduce:animate-none',
          night ? 'bg-[#0A2A66]/20 animate-pulse' : 'bg-[#CE6C2F]/25 animate-pulse',
        )}
      />
      <svg
        viewBox="0 0 48 48"
        className="relative size-8 shrink-0 sm:size-9"
        aria-hidden="true"
        focusable="false"
      >
        {night ? (
          <>
            <path
              d="M28 6a17 17 0 1 0 14 27.5A16.5 16.5 0 0 1 28 6Z"
              fill="#0A2A66"
              className="origin-center transition-transform duration-500 group-hover:-rotate-6"
            />
            <path
              d="m38 6 1.8 5 5 1.8-5 1.8-1.8 5-1.8-5-5-1.8 5-1.8Z"
              fill="#E99E65"
              className="animate-pulse motion-reduce:animate-none"
            />
            <circle
              cx="14"
              cy="12"
              r="1.6"
              fill="#CE6C2F"
              className="animate-ping motion-reduce:animate-none"
            />
          </>
        ) : afternoon ? (
          <>
            <g className="origin-center animate-[spin_26s_linear_infinite] motion-reduce:animate-none">
              {Array.from({ length: 8 }, (_, i) => (
                <path
                  key={i}
                  d="M24 4.5v5"
                  transform={`rotate(${i * 45} 24 24)`}
                  stroke="#E99E65"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
              ))}
            </g>
            <circle cx="24" cy="24" r="10.5" fill="#CE6C2F" />
            <circle cx="21" cy="21" r="3" fill="#F6C59F" opacity="0.55" />
          </>
        ) : (
          <>
            <g className="origin-[24px_30px] transition-transform duration-500 group-hover:scale-105">
              {[-75, -45, -15, 15, 45, 75].map((a) => (
                <path
                  key={a}
                  d="M24 8v5"
                  transform={`rotate(${a} 24 30)`}
                  stroke={morning ? '#CE6C2F' : '#AD5528'}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  className="animate-pulse motion-reduce:animate-none"
                />
              ))}
              <path d="M11 30a13 13 0 0 1 26 0Z" fill={morning ? '#E99E65' : '#CE6C2F'} />
            </g>
            <path
              d="M5 33h38M11 38.5h26M17 43.5h14"
              stroke={morning ? '#CE6C2F' : '#0A2A66'}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>
    </span>
  );
}

export default function TodayOverview({
  now,
  name,
  feeds,
}: {
  now: Date;
  name: string;
  feeds: AdminTaskFeeds;
}) {
  const [selectedFilter, setSelectedFilter] = useState<'all' | 'urgent' | TaskModule>('all');

  const dateLabel = useMemo(
    () =>
      now.toLocaleDateString('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    [now],
  );

  const allQueueItems = useMemo(() => {
    return modules.flatMap((mod) => {
      const feed = feeds[mod.id];
      return (feed?.items ?? []).map((item) => ({
        ...item,
        moduleId: mod.id,
        moduleTitle: mod.title,
        fallbackHref: mod.href,
      }));
    });
  }, [feeds]);

  const urgentCount = useMemo(
    () => allQueueItems.filter((item) => item.urgent).length,
    [allQueueItems],
  );

  const filteredItems = useMemo(() => {
    if (selectedFilter === 'all') return allQueueItems;
    if (selectedFilter === 'urgent') return allQueueItems.filter((i) => i.urgent);
    return allQueueItems.filter((i) => i.moduleId === selectedFilter);
  }, [allQueueItems, selectedFilter]);

  return (
    <section
      aria-label="Today overview"
      onKeyDown={(e) => {
        if (e.key === 'Escape') setSelectedFilter('all');
      }}
      className="mx-auto w-full max-w-[1380px] space-y-6 pb-10"
    >
      {/* 1. Animated Greeting Hero Banner */}
      <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-[#DCE4EF] bg-gradient-to-r from-[#EEF3FB] via-white to-[#FDF7F2] px-5 py-5 shadow-[0_2px_12px_-4px_rgba(10,42,102,0.06)] sm:flex-row sm:items-center sm:px-6">
        <div className="flex items-center gap-4">
          <AnimatedGreetingIcon hour={now.getHours()} />
          <div className="space-y-0.5">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#64748B]">
              {dateLabel}
            </p>
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-[#0A2A66] sm:text-[28px]">
              {getTimeBasedGreeting(name, now)}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F172A] tabular-nums shadow-2xs">
            <Sparkles className="size-3.5 text-[#CE6C2F]" />
            <span>{allQueueItems.length} Active Tasks</span>
          </span>
          {urgentCount > 0 && (
            <button
              type="button"
              onClick={() =>
                setSelectedFilter((cur) => (cur === 'urgent' ? 'all' : 'urgent'))
              }
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold tabular-nums transition cursor-pointer',
                selectedFilter === 'urgent'
                  ? 'bg-[#B42318] text-white shadow-sm'
                  : 'border border-[#FECACA] bg-[#FEF2F2] text-[#B42318] hover:bg-[#FEE2E2]',
              )}
            >
              <AlertCircle className="size-3.5" />
              <span>{urgentCount} Urgent</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Six Interactive Module Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {modules.map((module) => {
          const Icon = module.icon;
          const feed = feeds[module.id] ?? { state: 'unavailable', items: [] };
          const { state, items } = feed;
          const available = state === 'ready' || state === 'partial';
          const clear = state === 'ready' && items.length === 0;
          const urgent = items.some((item) => item.urgent);
          const isSelected = selectedFilter === module.id;
          const count = state === 'partial' ? `${items.length}+` : String(items.length);

          const statusLabel =
            state === 'loading'
              ? 'Loading…'
              : state === 'unavailable'
                ? 'Unavailable'
                : clear
                  ? 'All caught up'
                  : urgent
                    ? 'Needs attention'
                    : `${count} pending`;

          const pillTone = urgent
            ? 'bg-[#FEE2E2] text-[#991B1B] ring-1 ring-[#FECACA]'
            : items.length > 0
              ? 'bg-[#FEF3C7] text-[#92400E] ring-1 ring-[#FDE68A]'
              : clear
                ? 'bg-[#DCFCE7] text-[#166534] ring-1 ring-[#BBF7D0]'
                : 'bg-[#F1F5F9] text-[#64748B]';

          return (
            <article
              key={module.id}
              className={cn(
                'group relative flex flex-col justify-between overflow-hidden rounded-2xl border bg-white p-5 transition-all duration-300 ease-out hover:-translate-y-1 hover:shadow-[0_14px_28px_-12px_rgba(10,42,102,0.18)]',
                isSelected
                  ? 'border-[#0A2A66] ring-2 ring-[#0A2A66]/15'
                  : 'border-[#DCE4EF] hover:border-[#94A3B8]',
              )}
            >
              <div
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b opacity-80 transition-opacity group-hover:opacity-100',
                  module.tint,
                )}
              />

              <div className="relative space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    aria-expanded={isSelected}
                    onClick={() =>
                      setSelectedFilter((cur) => (cur === module.id ? 'all' : module.id))
                    }
                    className="flex items-center gap-3 text-left focus:outline-none cursor-pointer"
                  >
                    <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#0A2A66] text-white shadow-xs transition-transform duration-300 group-hover:scale-105 group-hover:bg-[#14377A]">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <div>
                      <h2 className="text-[17px] font-bold tracking-[-0.015em] text-[#0F172A] group-hover:text-[#0A2A66]">
                        {module.title}
                      </h2>
                      <span
                        className={cn(
                          'mt-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                          pillTone,
                        )}
                      >
                        {clear && <CheckCircle2 className="size-3" aria-hidden="true" />}
                        {statusLabel}
                      </span>
                    </div>
                  </button>

                  {available && (
                    <span className="rounded-xl bg-[#F8FAFC] px-3 py-1 text-lg font-bold tabular-nums text-[#0A2A66] ring-1 ring-[#E2E8F0]">
                      {count}
                    </span>
                  )}
                </div>

                <div className="min-h-[52px] space-y-1.5 border-t border-[#EEF2F6] pt-3">
                  {items.length > 0 ? (
                    items.slice(0, 2).map((item) => (
                      <a
                        key={item.id}
                        href={item.href ?? module.href}
                        className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition hover:bg-[#F1F5F9]"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className={cn(
                              'size-1.5 shrink-0 rounded-full',
                              item.urgent ? 'bg-[#DC2626]' : 'bg-[#CE6C2F]',
                            )}
                          />
                          <span className="truncate font-medium text-[#1E293B]">
                            {item.title}
                          </span>
                        </span>
                        <span className="shrink-0 truncate max-w-[110px] text-[11px] text-[#64748B]">
                          {item.detail}
                        </span>
                      </a>
                    ))
                  ) : (
                    <p className="px-1 text-xs text-[#64748B]">
                      {state === 'loading'
                        ? 'Checking active records…'
                        : clear
                          ? 'No pending actions right now.'
                          : 'Open workspace to view records.'}
                    </p>
                  )}
                </div>
              </div>

              <div className="relative mt-3 flex items-center justify-between border-t border-[#EEF2F6] pt-3">
                {items.length > 2 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedFilter((cur) => (cur === module.id ? 'all' : module.id))
                    }
                    className="text-xs font-semibold text-[#475569] hover:text-[#0A2A66] cursor-pointer"
                  >
                    {isSelected ? 'Showing below' : `+${items.length - 2} more in queue`}
                  </button>
                ) : (
                  <span />
                )}

                <a
                  href={module.href}
                  aria-label={'Open ' + module.title}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0A2A66] transition-transform group-hover:translate-x-0.5 hover:underline"
                >
                  Open {module.title} <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </article>
          );
        })}
      </div>

      {/* 3. Live Priority Action Queue */}
      <div className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-[#0F172A]">Priority Action Queue</h2>
            <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0A2A66] ring-1 ring-[#CBD5E1]">
              {filteredItems.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedFilter('all')}
              className={cn(
                'rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer',
                selectedFilter === 'all'
                  ? 'bg-[#0A2A66] text-white'
                  : 'bg-white text-[#475569] hover:text-[#0F172A]',
              )}
            >
              All ({allQueueItems.length})
            </button>
            {modules.map((m) => {
              const c = feeds[m.id]?.items.length ?? 0;
              if (c === 0 && selectedFilter !== m.id) return null;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    setSelectedFilter((cur) => (cur === m.id ? 'all' : m.id))
                  }
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer',
                    selectedFilter === m.id
                      ? 'bg-[#0A2A66] text-white'
                      : 'bg-white text-[#475569] hover:text-[#0F172A]',
                  )}
                >
                  {m.title} ({c})
                </button>
              );
            })}
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="flex items-center justify-center gap-2 px-5 py-8 text-sm font-medium text-[#166534]">
            <CheckCircle2 className="size-4" />
            <span>No pending tasks in this queue.</span>
          </div>
        ) : (
          <ul className="divide-y divide-[#EEF2F6]">
            {filteredItems.slice(0, 15).map((item) => (
              <li key={`${item.moduleId}:${item.id}`}>
                <a
                  href={item.href ?? item.fallbackHref}
                  className="group flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-[#F8FAFC]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={cn(
                        'rounded-md px-2 py-0.5 text-[11px] font-semibold',
                        item.urgent
                          ? 'bg-[#FEE2E2] text-[#991B1B]'
                          : 'bg-[#EEF3FB] text-[#0A2A66]',
                      )}
                    >
                      {item.moduleTitle}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#0F172A] group-hover:text-[#0A2A66]">
                        {item.title}
                      </p>
                      <p className="truncate text-xs text-[#64748B]">{item.detail}</p>
                    </div>
                  </div>

                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0A2A66] transition-transform group-hover:translate-x-0.5">
                    <span>Open</span>
                    <ArrowRight className="size-3.5" />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
