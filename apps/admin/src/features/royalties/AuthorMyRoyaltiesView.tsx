import { useMemo, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { downloadPublishedRoyaltyStatement } from '../../../../main/src/lib/accountDocumentPdf';
import { money } from '../../domain/workspace';
import { CHANNEL_DISPLAY_NAMES, formatPeriodLabel } from './royaltyModel';
import type { Channel } from './royaltyModel';
import type { AuthorEarningsRow } from '../portal/authorPortalModel';
import { buildAuthorEarningsCsv } from '../portal/authorPortalModel';
import { downloadRoyaltyVoucherPdf } from './royaltyVoucherPdf';
import { ChannelLabel } from './ChannelBrandMark';
import { Button, Select, Status } from '@/design-system';

export interface AuthorMyRoyaltiesViewProps {
  authorName: string;
  authorId?: string;
  statements: AuthorEarningsRow[];
  books: Array<{ id: string; title: string }>;
  readOnlyPreview?: boolean;
}

// Only author-scoped published statement rows supplied by the existing portal model.
// No inferred sales transactions, format allocation or provider records.
async function downloadStatement(author: string, period: string, rows: AuthorEarningsRow[]) {
  return downloadPublishedRoyaltyStatement(author,period,rows,{money,period:formatPeriodLabel,channel:value=>CHANNEL_DISPLAY_NAMES[value as Channel]??value});
}

export default function AuthorMyRoyaltiesView({ authorName, authorId, statements, books, readOnlyPreview = false }: AuthorMyRoyaltiesViewProps) {
  const [mode, setMode] = useState<'month' | 'year'>('month');
  const [year, setYear] = useState('');
  const [month, setMonth] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [bookFilter,setBookFilter]=useState('');
  const bookOptions = useMemo(() => {
    const titles = new Map(books.map(book => [book.id, book.title]));
    for (const row of statements) if (!titles.has(row.projectId)) titles.set(row.projectId,row.bookTitle);
    const counts = new Map<string,number>();
    return Array.from(titles, ([value,title]) => {
      const index = (counts.get(title) ?? 0) + 1;
      counts.set(title,index);
      return {value,label:index===1 ? title : title+' ('+index+')'};
    });
  }, [books, statements]);
  const selectedBook = bookOptions.some(option => option.value===bookFilter) ? bookFilter : '';
  const rows = useMemo(() => statements.filter(row=>!selectedBook||row.projectId===selectedBook).sort((a,b) => b.period.localeCompare(a.period) || b.id.localeCompare(a.id)), [statements,selectedBook]);
  const payments = useMemo(() => rows.filter(row => row.status === 'Paid')
    .sort((a, b) => (b.paymentDate ?? '').localeCompare(a.paymentDate ?? '')), [rows]);
  const years = [...new Set(rows.map(r => r.period.slice(0,4)))];
  const selectedYear = years.includes(year) ? year : years[0] ?? '';
  const months = [...new Set(rows.filter(r => r.period.startsWith(selectedYear + '-')).map(r => r.period))];
  const selectedMonth = months.includes(month) ? month : months[0] ?? '';
  const selected = rows.filter(r => mode === 'year' ? r.period.startsWith(selectedYear + '-') : r.period === selectedMonth);
  const recent = [...new Set(rows.map(row=>row.period))].slice(0,5);
  const published = rows.map(row=>Date.parse(row.publishedAt ?? '')).filter(Number.isFinite);
  const latest = published.length ? new Date(Math.max(...published)).toLocaleDateString('en-IN', {day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}) : null;
  const total = rows.reduce((a,r) => ({ earned:a.earned+r.amount, paid:a.paid+(r.status==='Paid'?r.amount:0), pending:a.pending+(r.status==='Paid'?0:r.amount), units:a.units+r.units }), {earned:0,paid:0,pending:0,units:0});
  const split = (format: 'paperback' | 'ebook') => {
    const qty = (r: AuthorEarningsRow) => format === 'paperback' ? r.paperbackQty : r.ebookQty;
    const rate = (r: AuthorEarningsRow) => format === 'paperback' ? r.paperbackRate : r.ebookRate;
    const hasAll = rows.every(r => r.units === 0 || (r.paperbackQty !== undefined && r.ebookQty !== undefined && r.paperbackQty + r.ebookQty === r.units));
    const exact = hasAll && rows.length>0 && rows.every(r =>
      (!r.paperbackQty || r.paperbackRate !== undefined) && (!r.ebookQty || r.ebookRate !== undefined) &&
      (r.paperbackQty??0)*(r.paperbackRate??0)+(r.ebookQty??0)*(r.ebookRate??0)===r.amount);
    return { count: hasAll ? rows.reduce((sum,r)=>sum+(qty(r)??0),0) : null, amount: exact ? rows.reduce((sum,r)=>sum+(qty(r)??0)*(rate(r)??0),0) : null };
  };
  const card = 'rounded-xl bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)]';
  async function voucher(row: AuthorEarningsRow) {
    setBusy(row.id); setError('');
    try { await downloadRoyaltyVoucherPdf({...row, authorName, authorId, utrReference: row.status === 'Paid' ? row.utrReference : undefined}); }
    catch { setError('Unable to download voucher. Try again.'); } finally { setBusy(''); }
  }
  async function exportPdf() {
    setBusy('pdf'); setError('');
    try { await downloadStatement(authorName, mode === 'year' ? selectedYear : selectedMonth, selected); }
    catch { setError('Unable to download statement. Try again.'); } finally { setBusy(''); }
  }
  function exportCsv() {
    const url=URL.createObjectURL(new Blob([buildAuthorEarningsCsv(authorName,selected)],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a'); a.href=url; a.download='astralink-royalty-'+(mode==='year'?selectedYear:selectedMonth)+'.csv'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <div className="space-y-4">
    {bookOptions.length>1&&<div className="max-w-sm"><Select className="min-h-11" aria-label="Filter royalty statements by title" value={selectedBook} onValueChange={value=>{setBookFilter(value);setError('')}} options={[{value:'',label:'All titles'},...bookOptions]}/></div>}
    {!rows.length ? (
      <div className={card + ' grid gap-5 p-5 sm:p-6 lg:grid-cols-2'}>
        <section aria-label="Royalty earnings" className="space-y-4 tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-[var(--ds-slate)]">Total royalty earnings</span>
            <Status tone="warning" label="Pending" />
          </div>
          <div className="text-4xl font-semibold tracking-tight text-[var(--ds-navy)]">
            {money(0)}
          </div>
          <div className="grid grid-cols-2 gap-4 pt-1">
            <div>
              <div className="text-xs text-[var(--ds-slate)]">Royalties received</div>
              <div className="mt-1 text-lg font-semibold text-[var(--ds-navy)]">{money(0)}</div>
            </div>
            <div>
              <div className="text-xs text-[var(--ds-slate)]">Pending payout</div>
              <div className="mt-1 text-lg font-semibold text-[var(--ds-copper-shadow)]">
                {money(0)}
              </div>
            </div>
          </div>
        </section>
        <section className="flex flex-col justify-between space-y-3 border-t border-[var(--ds-border-subtle)] pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-medium text-[var(--ds-slate)]">Copies sold</span>
            <strong className="text-2xl tabular-nums text-[var(--ds-navy)]">0</strong>
          </div>
          <p className="text-xs text-[var(--ds-text-muted)]">
            {selectedBook
              ? 'No royalty statement has been issued for this title yet.'
              : 'Royalty Dashboard is active. Earnings and statements appear here once reporting periods are published.'}
          </p>
          {selectedBook && (
            <div>
              <Button variant="secondary" size="sm" onClick={() => setBookFilter('')}>
                Show all titles
              </Button>
            </div>
          )}
        </section>
      </div>
    ) : (
      <>
      <div className={card+' grid gap-5 p-4 sm:p-6 lg:grid-cols-2 lg:gap-6'}>
    <section aria-label="Royalty earnings" className="min-w-0 space-y-4 tabular-nums [overflow-wrap:anywhere]">
      <dl className="space-y-4">
        <div><dt className="text-sm text-[var(--ds-slate)]">Total royalty earnings</dt><dd className="mt-1 break-words text-4xl font-semibold tracking-tight text-[var(--ds-navy)]">{money(total.earned)}</dd></div>
        <div className="grid grid-cols-2 gap-4">
          <div><dt className="text-sm text-[var(--ds-slate)]">Royalties received</dt><dd className="mt-1 break-words text-xl font-semibold text-[var(--ds-navy)]">{money(total.paid)}</dd></div>
          <div><dt className="text-sm text-[var(--ds-slate)]">Awaiting payout</dt><dd className="mt-1 break-words text-xl font-semibold text-[var(--ds-copper-shadow)]">{money(total.pending)}</dd></div>
        </div>
      </dl>
      {total.earned>0&&total.paid>=0&&total.pending>=0&&<div role="img" aria-label={`Paid ${money(total.paid)}; pending ${money(total.pending)}`} className="flex h-2 overflow-hidden rounded-full bg-[var(--ds-border-subtle)]"><span className="bg-[#0A2A66]" style={{width:`${Math.min(100,total.paid/total.earned*100)}%`}}/><span className="flex-1 bg-[#E6B38F]"/></div>}
      <p className="text-xs text-[var(--ds-text-muted)]">{latest ? 'Latest statement issued '+latest : 'Latest reporting period · '+formatPeriodLabel(recent[0])}</p>
    </section>
    <section className="min-w-0 space-y-4 border-t border-[var(--ds-border-subtle)] pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
      <div className="flex items-baseline justify-between gap-2"><h2 className="text-base font-medium text-[var(--ds-slate)]">Copies sold</h2><strong className="text-2xl tabular-nums text-[var(--ds-navy)]">{total.units}</strong></div>
      {(['paperback','ebook'] as const).map(format=>{const s=split(format);return <div key={format} className="space-y-2"><div className="flex flex-wrap items-baseline justify-between gap-2"><span className="text-sm font-medium">{format==='paperback'?'Paperback':'eBook'}</span><div className="text-right text-sm tabular-nums"><strong>{s.count===null?'Not available':s.count+' copies'}</strong>{s.amount!==null&&<span className="ml-2 text-xs text-[var(--ds-slate)]">{money(s.amount)}</span>}</div></div>{s.count!==null&&s.count>=0&&total.units>0&&s.count<=total.units&&<div className="h-1.5 overflow-hidden rounded-full bg-[var(--ds-border-subtle)]"><div className={format==='paperback'?'h-full rounded-full bg-[#0A2A66]':'h-full rounded-full bg-[#CE6C2F]'} style={{width:`${s.count/total.units*100}%`}}/></div>}</div>})}
    </section>
      </div>
      {!readOnlyPreview && (
        <details className={card+' px-4 sm:px-5'}>
          <summary className="cursor-pointer py-4 font-semibold text-[var(--ds-navy)] focus-visible:outline-offset-4">
            Download statement <span className="ml-1 text-xs font-normal text-[var(--ds-slate)]">PDF / CSV</span>
          </summary>
          <div className="space-y-4 pb-5">
        <div className="flex gap-1 rounded-xl bg-[var(--astral-ice-tint)] p-1" role="group" aria-label="Statement period">{(['month','year'] as const).map(m=><button type="button" key={m} aria-pressed={mode===m} onClick={()=>setMode(m)} className={'flex-1 min-h-11 rounded-lg text-sm font-medium '+(mode===m?'bg-[var(--ds-surface)] text-[var(--ds-navy)] shadow-sm':'text-[var(--ds-text-muted)]')}>{m==='month'?'Monthly':'Yearly'}</button>)}</div>
        <div className="grid gap-3 sm:grid-cols-2"><Select className="min-h-11" aria-label="Statement year" value={selectedYear} onValueChange={v=>{setYear(v);setMonth('')}} options={years.map(v=>({value:v,label:v}))}/>{mode==='month'&&<Select className="min-h-11" aria-label="Statement month" value={selectedMonth} onValueChange={setMonth} options={months.map(v=>({value:v,label:formatPeriodLabel(v)}))}/>}</div><div className="flex flex-wrap gap-2"><Button className="min-h-11" disabled={!selected.length||!!busy||readOnlyPreview} leadingIcon={<Download className="size-4"/>} onClick={()=>void exportPdf()}>{busy==='pdf'?'Preparing…':'Download PDF'}</Button><Button className="min-h-11" variant="secondary" disabled={!selected.length||!!busy||readOnlyPreview} onClick={exportCsv}>CSV</Button></div>
          </div>
        </details>
      )}
    {payments.length > 0 && (
      <details className="border-y border-[var(--ds-border-subtle)]">
        <summary className="cursor-pointer py-4 font-semibold text-[var(--ds-navy)] focus-visible:outline-offset-4">
          Royalty payment history
        </summary>
        <p className="text-xs text-[var(--ds-text-muted)]">Amounts are shown per statement. One transfer can cover several statements.</p>
        <ul className="divide-y divide-[var(--ds-border-subtle)]">
          {payments.map(row => (
            <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 py-4 text-sm tabular-nums">
              <div className="min-w-0 flex-1 basis-44 space-y-1">
                <div className="break-words font-medium">{row.bookTitle}</div>
                <div className="text-xs text-[var(--ds-slate)]">
                  {formatPeriodLabel(row.period)} · {CHANNEL_DISPLAY_NAMES[row.channel as Channel] ?? row.channel}
                </div>
                <div className="text-xs text-[var(--ds-text-muted)]">
                  {row.paymentDate ? <time dateTime={row.paymentDate}>Paid on {row.paymentDate}</time> : 'Payment date unavailable'}
                  {row.utrReference && <span className="font-mono"> · Ref ••••{row.utrReference.slice(-4)}</span>}
                </div>
              </div>
              <div className="text-right">
                <div className="font-semibold">{money(row.amount)}</div>
                {!readOnlyPreview && <Button variant="ghost" className="min-h-11" size="sm" disabled={!!busy}
                  aria-label={'Download voucher for ' + row.bookTitle + ', ' + row.period + ', ' + row.channel}
                  onClick={() => void voucher(row)}>Voucher</Button>}
              </div>
            </li>
          ))}
        </ul>
      </details>
    )}
    <section className="space-y-3"><h2 className="text-[18px] font-semibold">Recent statements</h2>
      <div className="divide-y divide-[var(--ds-border-subtle)]">
        {recent.map(period=>{const entries=rows.filter(r=>r.period===period);return <div key={period} className="py-4 space-y-3"><h3 className="text-[13px] font-medium text-[var(--ds-text-muted)]">{formatPeriodLabel(period)}</h3>{entries.length===0?<p className="text-[13px] text-[var(--ds-text-muted)]">No published statements</p>:entries.map(row=><div key={row.id} className="flex flex-wrap justify-between items-center gap-3"><div className="min-w-0 flex-1 space-y-1"><ChannelLabel channel={row.channel} compact/><div className="text-[14px] font-medium break-words">{row.bookTitle}</div><div className="text-[12px] text-[var(--ds-text-muted)]">{row.paperbackQty===undefined&&row.ebookQty===undefined?row.units+' net copies':'Paperback: '+(row.paperbackQty??'—')+' · eBook: '+(row.ebookQty??'—')}</div><Status tone={row.status==='Paid'?'success':row.status==='Processing'?'info':'warning'} label={row.status}/>{row.status==='Paid' && row.paymentDate && <p className="text-xs">Paid on {row.paymentDate.slice(0,10)}</p>}</div><div className="text-right"><div className="font-semibold tabular-nums">{money(row.amount)}</div>{!readOnlyPreview&&<Button variant="ghost" className="min-h-11" size="sm" disabled={!!busy} leadingIcon={<FileText className="size-3.5"/>} onClick={()=>void voucher(row)}>{row.status==='Paid'?'Voucher':'Statement'}</Button>}</div></div>)}</div>})}
      </div>
    </section>

      </>
    )}
    {error && <p role="alert" className="sticky bottom-4 rounded-xl border bg-white p-3 text-sm text-[var(--ds-danger-text)]">{error}</p>}
  </div>;
}
