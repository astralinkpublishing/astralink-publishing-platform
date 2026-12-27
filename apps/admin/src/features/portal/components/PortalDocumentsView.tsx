import {matchesDocument} from '../../../../../main/src/features/account/accountDocumentsClient';
import { AccountDocumentRow } from '../../../../../main/src/components/common/AccountDocumentRow';
import { useMemo, useState } from 'react';
import { Download, FileSignature, FileText, ReceiptText, Wallet } from 'lucide-react';
import type { AuthorDocumentItem, AuthorDocumentKind } from '../authorAccountModel';
import { Button, EmptyState, Select, Status } from '@/design-system';

type FilterKind = 'all' | AuthorDocumentKind;

const FILTER_OPTIONS: Array<{ id: FilterKind; label: string }> = [
  { id: 'all', label: 'All documents' },
  { id: 'agreement', label: 'Agreements' },
  { id: 'isbn_letter', label: 'ISBN documents' },
  { id: 'receipt', label: 'Payment acknowledgments' },
  { id: 'royalty_statement', label: 'Royalty statements' },
];

function iconForKind(kind: AuthorDocumentKind) {
  if (kind === 'agreement') return FileSignature;
  if (kind === 'receipt') return ReceiptText;
  if (kind === 'royalty_statement') return Wallet;
  return FileText;
}

export default function PortalDocumentsView({
  documents,
  busyId,
  onDownloadLocalAgreement,
  onDownloadConnectedAgreement,
  onDownloadIsbnLetter,
  onOpenRoyalties,
  onOpenPayments,
}: {
  documents: AuthorDocumentItem[];
  busyId: string;
  onDownloadLocalAgreement: (item: AuthorDocumentItem) => void;
  onDownloadConnectedAgreement?: (agreementId: string, revision: number) => void;
  onDownloadIsbnLetter?: (item: AuthorDocumentItem) => void;
  onOpenRoyalties?: () => void;
  onOpenPayments?: () => void;
}) {
  const [search,setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKind>('all');

  const counts = useMemo(() => {
    const map: Record<FilterKind, number> = {
      all: documents.length,
      agreement: 0,
      isbn_letter: 0,
      receipt: 0,
      royalty_statement: 0,
    };
    for (const doc of documents) {
      map[doc.kind] += 1;
    }
    return map;
  }, [documents]);

  const filtered = useMemo(
    () => documents.filter(d => (filter==='all'||d.kind===filter) && matchesDocument(search,d.title,d.subtitle,d.date)),
    [documents, filter, search],
  );

  return (
    <div className="space-y-6" data-testid="portal-documents-view">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[var(--ds-text)] lg:text-[28px]">
          Documents
        </h1>
      </div>

      <div className="max-w-sm"><Select aria-label="Filter documents" value={filter} onValueChange={value=>{if(FILTER_OPTIONS.some(opt=>opt.id===value))setFilter(value as FilterKind);}} options={FILTER_OPTIONS.map(opt=>({value:opt.id,label:`${opt.label} (${counts[opt.id]})`}))}/></div>

      <input type="search" aria-label="Search documents" placeholder="Book title, document type or date" value={search} onChange={event=>setSearch(event.target.value)} className="min-h-11 w-full rounded-xl border border-[var(--ds-border)] px-4 text-sm"/>
      {filtered.length === 0 ? (
        <EmptyState
          title={search.trim()?'No matching documents':'No documents in this category yet'}

        />
      ) : (
        <ul className="divide-y divide-[var(--ds-border-subtle)]">
          {filtered.map((item) => {
            const Icon = iconForKind(item.kind);
            const isBusy = busyId === item.id || (item.agreement && busyId === item.agreement.id);

            return (
              <AccountDocumentRow
                key={item.id}
                icon={<Icon size={17} />}
                title={item.title}
                detail={<>{item.subtitle}{item.date ? ` · ${item.date}` : ''}
                  <span className="ml-2"><Status tone={item.statusTone} label={item.statusLabel} inline /></span>
                </>}
                actions={<>
                  {item.kind === 'agreement' && item.agreement && (
                    <Button
                      variant="secondary"
                      loading={Boolean(isBusy)}
                      leadingIcon={<Download className="size-4" />}
                      className="min-h-[44px]"
                      onClick={() => onDownloadLocalAgreement(item)}
                    >
                      Download PDF
                    </Button>
                  )}
                  {item.kind === 'agreement' &&
                    !item.agreement &&
                    item.connectedAgreementId &&
                    item.connectedAgreementRevision &&
                    onDownloadConnectedAgreement && (
                      <Button
                        variant="secondary"
                        loading={Boolean(isBusy)}
                        leadingIcon={<Download className="size-4" />}
                        className="min-h-[44px]"
                        onClick={() =>
                          onDownloadConnectedAgreement(
                            item.connectedAgreementId!,
                            item.connectedAgreementRevision!,
                          )
                        }
                      >
                        Download PDF
                      </Button>
                    )}
                  {item.kind === 'isbn_letter' && onDownloadIsbnLetter && (
                    <Button
                      variant="secondary"
                      loading={Boolean(isBusy)}
                      leadingIcon={<Download className="size-4" />}
                      className="min-h-[44px]"
                      onClick={() => onDownloadIsbnLetter(item)}
                    >
                      Download letter
                    </Button>
                  )}
                  {item.kind === 'receipt' && onOpenPayments && (
                    <Button
                      variant="ghost"
                      className="min-h-[44px]"
                      onClick={onOpenPayments}
                    >
                      View payments
                    </Button>
                  )}
                  {item.kind === 'royalty_statement' && onOpenRoyalties && (
                    <Button
                      variant="ghost"
                      className="min-h-[44px]"
                      onClick={onOpenRoyalties}
                    >
                      View statement
                    </Button>
                  )}
                </>}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}
