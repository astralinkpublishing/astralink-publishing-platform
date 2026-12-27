import {useEffect, useRef, useState} from 'react';
import type {PrivateFile, PublishingOperationsAdapter} from '../../../backend/publishingOperations';
import {Button} from '@/design-system';

type Props = {api: PublishingOperationsAdapter; projectId: string; author: boolean};

export default function ProjectInvoices({api, projectId, author}: Props) {
  const [rows, setRows] = useState<PrivateFile[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const lock = useRef(false);

  useEffect(() => {
    let current = true;
    setBusy(true);
    setRows([]);
    setCursor(null);
    setError('');
    api.invoices(projectId).then(page => {
      if (!current) return;
      setRows(page.items);
      setCursor(page.nextCursor);
    }).catch(() => {
      if (current) setError('Invoices are unavailable. Refresh to try again.');
    }).finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [api, projectId, refresh]);

  async function perform(task: () => Promise<void>, message: string) {
    if (lock.current || busy) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try { await task(); }
    catch { setError(message); }
    finally { lock.current = false; setBusy(false); }
  }

  async function share() {
    if (!file || author) return;
    if (!/\.pdf$/i.test(file.name) || file.size < 1 || file.size > 20_000_000) {
      setError('Choose a PDF up to 20 MB.');
      return;
    }
    await perform(async () => {
      const saved = await api.uploadAndClearStaffFile(projectId, file, 'publishing_invoice');
      if (saved.status !== 'approved' || saved.category !== 'publishing_invoice') throw Error();
      setRows(previous => [saved, ...previous.filter(row => row.id !== saved.id)]);
      setNotice('Invoice shared. The payment balance is unchanged.');
      setFile(null);
      if (input.current) input.current.value = '';
    }, 'Sharing could not be confirmed. Refresh the invoice list before retrying.');
  }

  return <section className="space-y-3 rounded-xl border border-[var(--ds-border)] p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">GST invoices</h3>
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => {setNotice(''); setRefresh(value => value+1);}}>Refresh</Button>
    </div>
    {!author && <div className="space-y-2">
      <label className="block">Upload an existing GST invoice (PDF, up to 20 MB)
        <input type="file" accept="application/pdf,.pdf" className="mt-2 block w-full" ref={input} disabled={busy}
          onChange={event => {setFile(event.target.files?.[0] ?? null); setNotice(''); setError('');}} />
      </label>
      <p>Check the book, author and amount. The PDF will appear in the author’s My Documents.</p>
      <Button type="button" size="sm" disabled={!file || busy || !!error} onClick={() => void share()}>Upload and share PDF with author</Button>
    </div>}
    {busy && <p role="status">Working on invoices…</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {!busy && !error && !rows.length && <p>No invoices shared yet.</p>}
    {rows.map(row => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2">
      <span className="break-all">{row.name}</span>
      <Button type="button" size="sm" variant="secondary" disabled={busy}
        onClick={() => void perform(() => api.download(projectId,row.id,row.name),'Could not download the invoice. Refresh and try again.')}>Download PDF</Button>
    </div>)}
    {cursor && <Button type="button" variant="ghost" disabled={busy} onClick={() => void perform(async () => {
      const page = await api.invoices(projectId,cursor);
      setRows(previous => [...previous, ...page.items.filter(item => !previous.some(row => row.id === item.id))]);
      setCursor(page.nextCursor);
    }, 'Could not load more invoices.')}>More invoices</Button>}
  </section>;
}
