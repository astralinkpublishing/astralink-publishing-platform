import { useMemo } from 'react';
import {
  EmptyState,
  Section,
  Status,
} from '../../design-system';
import type { ExternalToolsConfig } from '../../domain/externalTools';
import type {
  BooksCatalogueExtensionState,
  CatalogueBookRecord,
} from './catalogueModel';
import { formatRupeesFromPaise } from './catalogueModel';

export interface BookStorefrontWorkspaceProps {
  books: CatalogueBookRecord[];
  ext: BooksCatalogueExtensionState;
  externalTools: ExternalToolsConfig;
  previewMode: boolean;
  catalogueApiBaseUrl: string;
  getBearerToken?: () => Promise<string | null>;
  onExtChange: (next: BooksCatalogueExtensionState) => void;
  onOpenBook: (bookId: string) => void;
}

export function BookStorefrontWorkspace({
  books,
  onOpenBook,
}: BookStorefrontWorkspaceProps) {
  const liveBooks = useMemo(
    () => books.filter((b) => b.stage === 'live'),
    [books],
  );
  return (
    <div className="space-y-6">
      {/* Published storefront listings */}
      <Section title="Published books and editions">
        {liveBooks.length === 0 ? (
          <EmptyState
            title="No live storefront listings"
            description="Published editions appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--ds-border)] text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-slate)]">
                  <th className="py-2.5 pr-4">Book & edition</th>
                  <th className="py-2.5 px-3">Storefront</th>
                  <th className="py-2.5 px-3 text-right">Pricing</th>
                  <th className="py-2.5 px-3 text-right">Inventory</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                {liveBooks.flatMap((book) =>
                  book.editions.map((ed) => {
                    return (
                      <tr key={`${book.bookId}:${ed.editionId}`}>
                        <td className="py-3 pr-4">
                          <button
                            type="button"
                            onClick={() => onOpenBook(book.bookId)}
                            className="text-left font-semibold text-[var(--ds-text)] hover:text-[var(--ds-navy)]"
                          >
                            {book.title}
                          </button>
                          <div className="text-[12px] text-[var(--ds-text-muted)]">
                            {ed.formatLabel} · {ed.language}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <Status
                            label={book.storefrontVisible && ed.available ? 'Visible' : 'Hidden'}
                            tone={book.storefrontVisible && ed.available ? 'success' : 'neutral'}
                          />
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-[var(--ds-text)]">
                          {ed.sellingPricePaise > 0
                            ? formatRupeesFromPaise(ed.sellingPricePaise)
                            : 'Not set'}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-[var(--ds-text)]">
                          {ed.isPhysical ? `${ed.availableQuantity} available` : 'Digital'}
                        </td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
