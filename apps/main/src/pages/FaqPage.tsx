import React, { useMemo, useRef, useState } from 'react';
import { Search, X, Plus, Minus } from 'lucide-react';
import { FAQ_CATEGORIES, type PageId } from '../data/publishingData';
import { FAQ_TOPIC_LABELS, FAQ_TOTAL, searchFAQs } from '../lib/faqSearch';

interface FaqPageProps { onNavigate: (page: PageId) => void; }

const focusClass = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66]';
const topics = [{ id: 'all', title: 'All topics' }, ...FAQ_CATEGORIES.map(category => ({ id: category.id, title: FAQ_TOPIC_LABELS[category.id] || category.title }))];
const related: Record<string, { page: PageId; label: string }> = {
  Q01: { page: 'publish', label: 'Start publishing' },
  Q07: { page: 'plans', label: 'Explore publishing plans' },
  Q08: { page: 'plans', label: 'View plan prices and inclusions' },
  Q09: { page: 'plans', label: 'Compare publishing plans' },
  Q19: { page: 'portal', label: 'Author Portal' },
  Q20: { page: 'portal', label: 'Open Author Portal' },
  Q25: { page: 'plans', label: 'Compare eBook plans' },
  Q35: { page: 'contact', label: 'Contact us' },
  Q37: { page: 'terms', label: 'Read Terms & Conditions' },
  Q38: { page: 'publish', label: 'Start publishing' },
};

export const FaqPage: React.FC<FaqPageProps> = ({ onNavigate }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('getting-started');
  const searchRef = useRef<HTMLInputElement>(null);
  const previousTopic = useRef('getting-started');
  const hasSearch = Boolean(searchQuery.trim());
  const filtered = useMemo(() => searchFAQs(searchQuery, activeCategory), [searchQuery, activeCategory]);
  const matchingCount = filtered.reduce((count, category) => count + category.items.length, 0);
  const updateSearch = (value: string) => {
    if (!hasSearch && value.trim()) {
      previousTopic.current = activeCategory;
      setActiveCategory('all');
    } else if (hasSearch && !value.trim()) {
      setActiveCategory(previousTopic.current);
    }
    setSearchQuery(value);
  };
  const clearSearch = () => { updateSearch(''); searchRef.current?.focus(); };

  return (
    <div className="min-h-screen bg-white text-[#0A2A66]">
      <section aria-labelledby="faq-title" className="px-5 pt-24 pb-8 text-center sm:pt-28 sm:pb-10 lg:pt-32 lg:pb-12">
        <h1 id="faq-title" className="font-serif text-[34px] font-medium leading-[1.15] tracking-[-0.025em] sm:text-[44px] lg:text-[48px]">How can we help?</h1>
        <p className="mx-auto mt-3 max-w-[560px] text-sm leading-relaxed text-[#53647C] sm:text-base">Everything you need to know about your publishing journey.</p>
        <div role="search" className="relative mx-auto mt-6 max-w-[560px] sm:mt-7">
          <label className="sr-only" htmlFor="faq-search">Search frequently asked questions</label>
          <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#53647C]" />
          <input ref={searchRef} id="faq-search" type="search" value={searchQuery} onChange={event => updateSearch(event.target.value)}
            placeholder="Search for a question..." className="min-h-14 w-full rounded-[16px] border border-[#D5D9E0] bg-white py-3 pl-12 pr-12 text-base text-[#0A2A66] placeholder:text-[#68758A] focus:border-[#0A2A66] focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/15 [&::-webkit-search-cancel-button]:appearance-none" />
          {searchQuery && <button type="button" onClick={clearSearch} aria-label="Clear search" className={'absolute right-1.5 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-lg text-[#53647C] hover:text-[#0A2A66] ' + focusClass}><X aria-hidden="true" className="h-5 w-5" /></button>}
        </div>
      </section>

      <div className="mx-auto max-w-[1160px] px-5 pb-12 sm:px-8 lg:px-10 lg:pb-16">
        <div className="lg:grid lg:grid-cols-[224px_minmax(0,1fr)] lg:gap-12">
          <aside className="mb-7 lg:sticky lg:top-24 lg:mb-0 lg:self-start">
            <h2 id="faq-topics" className="mb-3 font-sans text-sm font-semibold text-[#53647C]">Browse topics</h2>
            <nav aria-labelledby="faq-topics" className="flex gap-2 overflow-x-auto p-1 lg:flex-col lg:overflow-visible lg:gap-1">
              {topics.map(topic => {
                const selected = topic.id === activeCategory;
                return <button key={topic.id} type="button" aria-pressed={selected} onClick={() => setActiveCategory(topic.id)}
                  className={'min-h-11 shrink-0 rounded-[12px] px-3.5 py-2.5 text-left text-sm font-medium transition-colors lg:w-full lg:whitespace-normal whitespace-nowrap ' + focusClass + (selected ? ' bg-[#EDF2F9] text-[#0A2A66]' : ' text-[#53647C] hover:bg-[#F5F7FA] hover:text-[#0A2A66]')}>{topic.title}</button>;
              })}
            </nav>
          </aside>
          <div id="faq-results" className="min-w-0 lg:border-l lg:border-[#E2E6EC] lg:pl-10">
            <p role="status" aria-live="polite" aria-atomic="true" className={hasSearch ? 'mb-5 text-sm text-[#53647C]' : 'sr-only'}>
              {hasSearch ? matchingCount + ' ' + (matchingCount === 1 ? 'result' : 'results') + ' found' : matchingCount + ' of ' + FAQ_TOTAL + ' questions'}
            </p>
            {filtered.length ? <div className="space-y-10">
              {filtered.map(category => <section key={category.id} aria-labelledby={'faq-topic-' + category.id}>
                <h2 id={'faq-topic-' + category.id} className="font-serif text-[26px] font-medium leading-tight tracking-tight sm:text-[28px]">{FAQ_TOPIC_LABELS[category.id] || category.title}</h2>
                <p className="mt-2 mb-5 text-sm leading-relaxed text-[#53647C]">{category.subtitle}</p>
                <div className="border-t border-[#E2E6EC]">
                  {category.items.map(item => <details key={item.qNum} className="group border-b border-[#E2E6EC]" id={'faq-' + item.qNum.toLowerCase()}>
                    <summary className={'flex min-h-[64px] cursor-pointer list-none items-center justify-between gap-4 rounded-sm py-4 text-[15px] font-medium leading-relaxed text-[#0A2A66] hover:text-[#AD5528] sm:text-base [&::-webkit-details-marker]:hidden ' + focusClass}>
                      <span>{item.question}</span>
                      <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center text-[#53647C]">
                        <Plus className="h-5 w-5 stroke-[1.5] group-open:hidden" /><Minus className="hidden h-5 w-5 stroke-[1.5] group-open:block" />
                      </span>
                    </summary>
                    <div className="max-w-[70ch] pb-5 pr-4 text-[15px] leading-[1.75] text-[#53647C] sm:pr-8">
                      <p>{item.answer}</p>
                      {related[item.qNum] && <button type="button" onClick={() => onNavigate(related[item.qNum].page)} className={'mt-2 min-h-11 rounded-sm text-sm font-semibold text-[#0A2A66] underline decoration-[#CE6C2F] underline-offset-4 ' + focusClass}>{related[item.qNum].label}</button>}
                    </div>
                  </details>)}
                </div>
              </section>)}
            </div> : <section className="rounded-[16px] border border-[#E2E6EC] px-5 py-12 text-center">
              <h2 className="font-serif text-2xl">No matching questions</h2>
              <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-[#53647C]">Try a different search term or browse all topics.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-3">
                <button type="button" onClick={clearSearch} className={'min-h-11 rounded-[12px] border border-[#D5D9E0] px-4 text-sm font-medium ' + focusClass}>Clear search</button>
                {activeCategory !== 'all' && <button type="button" onClick={() => setActiveCategory('all')} className={'min-h-11 rounded-[12px] bg-[#0A2A66] px-4 text-sm font-medium text-white ' + focusClass}>Search all topics</button>}
              </div>
            </section>}
          </div>
        </div>

        <section aria-labelledby="faq-support" className="mt-12 border-t border-[#E2E6EC] pt-9 text-center sm:mt-16 sm:pt-12">
          <h2 id="faq-support" className="font-serif text-[26px] font-medium sm:text-[30px]">Still have a question?</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#53647C] sm:text-base">Our publishing team is here to help.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button type="button" onClick={() => onNavigate('contact')} className={'inline-flex min-h-12 items-center justify-center rounded-[14px] bg-[#0A2A66] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#14377A] ' + focusClass}>Contact us</button>
            <a href="https://wa.me/917375070711?text=Hello%20Astralink%20Publishing!%20I%20have%20a%20question%20about%20publishing%20my%20book." target="_blank" rel="noopener noreferrer" className={'inline-flex min-h-12 items-center justify-center rounded-[14px] border border-[#D5D9E0] px-6 text-sm font-semibold text-[#0A2A66] transition-colors hover:bg-[#F5F7FA] ' + focusClass}>Chat on WhatsApp</a>
          </div>
        </section>
      </div>
    </div>
  );
};
