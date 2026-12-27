import { liveLink } from '../../domain/preview';
import type { Project } from '../projects/projectModel';
import { formats } from '../projects/projectModel';
import { evidence } from './distributionModel';
import type { OpsState } from './distributionModel';
import { ExternalLink } from 'lucide-react';
import { EmptyState, Status } from '@/design-system';
import type { StatusTone } from '@/design-system';

function externalListing(url: string): string | undefined {
  try {
    const listing = new URL(url);
    if (listing.protocol === 'https:' && !listing.username && !listing.password) {
      return liveLink(listing.href);
    }
  } catch {
    return undefined;
  }
}

export default function PublicationRecords({
  project,
  ops,
}: {
  project: Project;
  ops: OpsState;
}) {
  return (
    <section aria-label="Publication records" className="space-y-3">
      <div>
        <h3 className="text-[14px] font-bold text-[var(--ds-text)]">Publication records</h3>
        <p className="mt-0.5 text-[12px] text-[var(--ds-text-muted)]">
          Store and marketplace listings are managed separately.
        </p>
      </div>

      {project.editions.length === 0 ? (
        <EmptyState
          title="No editions configured"
          description="Add a paperback, hardcover, or eBook edition in Publishing Projects to track publication records."
        />
      ) : (
        <div className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
          {project.editions.map((edition) => {
            const catalogue = ops.catalogue.find(
              (row) => row.projectId === project.id && row.editionId === edition.id,
            );
            const relevant = catalogue && evidence(project, edition.id) === catalogue.evidence;
            const listing =
              relevant && catalogue.state !== 'withdrawn'
                ? externalListing(catalogue.purchaseUrl)
                : undefined;

            const status: { label: string; tone: StatusTone } = !catalogue
              ? { label: 'No catalogue record', tone: 'neutral' }
              : catalogue.state === 'withdrawn'
                ? { label: 'Withdrawn', tone: 'neutral' }
                : !relevant
                  ? { label: 'Evidence needs review', tone: 'warning' }
                  : catalogue.state === 'published_demo'
                    ? { label: 'Preview release recorded', tone: 'success' }
                    : { label: 'Draft', tone: 'info' };

            return (
              <div
                key={edition.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-[13px] text-[var(--ds-text)]">
                      {formats[edition.format]} · {edition.language}
                    </strong>
                    <Status tone={status.tone} label={status.label} />
                  </div>
                  <div className="text-[12px] text-[var(--ds-text-muted)]">
                    Edition {edition.id} ·{' '}
                    {edition.isbnStatus === 'reviewed_demo'
                      ? 'ISBN reviewed'
                      : 'ISBN not recorded'}
                  </div>
                </div>
                {listing && (
                  <a
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-1.5 text-[12px] font-semibold text-[var(--ds-navy)] hover:bg-[var(--ds-surface-hover)] whitespace-nowrap"
                    href={listing}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open listing reference <ExternalLink className="size-3.5" />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
