import { useState, type FormEvent } from 'react';
import { Button, Input } from '@/design-system';
import { ConnectedAuthorIdentityAdapter } from '../../backend/repositories';
import { publishingApiUrl } from '../../backend/publishingOperations';

type Result = { id: string; name: string; email: string };
export default function AuthorAccessSearch({ getBearerToken, onOpen }: {
  getBearerToken: () => Promise<string | null>;
  onOpen: (id: string) => void;
}) {
  const [rows, setRows] = useState<Result[]>([]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get('search') || '').trim();
    if (!query || busy) return;
    setBusy(true);
    setRows([]);
    setNotice('');
    try {
      const api = new ConnectedAuthorIdentityAdapter({ apiBaseUrl: publishingApiUrl(), getBearerToken });
      const {items} = await api.listAuthorDirectory({ search: query });
      const results = items.flatMap(row => typeof row.id === 'string' && typeof row.name === 'string'
        ? [{id:row.id, name:row.name, email:typeof row.email === 'string' ? row.email : ''}] : []);
      setRows(results.slice(0, 20));
      if (!results.length) setNotice('No matching author found.');
      else if (results.length > 20) setNotice('Showing 20 matches. Use an email address or author ID to narrow the results.');
    } catch {
      setNotice('Unable to search author accounts. Please try again.');
    } finally { setBusy(false); }
  }
  return (
    <details>
      <summary className="cursor-pointer py-2 text-sm font-medium">Users &amp; access</summary>
      <form onSubmit={search} className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <Input label="Author name, email or ID" name="search" required maxLength={160} disabled={busy} />
        </div>
        <Button type="submit" size="sm" variant="secondary" disabled={busy}>Find account</Button>
      </form>
      <p role="status" className="mt-2 text-sm">{busy ? 'Searching…' : notice}</p>
      {rows.map(row => <button key={row.id} type="button" onClick={() => onOpen(row.id)}
        className="block min-h-11 w-full break-words border-b border-[var(--ds-border)] py-2 text-left text-sm">
        {row.name} · {row.email} · {row.id}
      </button>)}
    </details>
  );
}
