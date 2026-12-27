import { Download, ShieldCheck } from 'lucide-react';
import { authorAgreementView, currentAgreement, rightsLabels } from './agreementModel';
import type { AgreementState } from './agreementModel';
import { currentProofs, fileKinds, formats, projectStatus } from '../projects/projectModel';
import type { Project } from '../projects/projectModel';
import { authorFulfillment } from '../books/distributionModel';
import type { OpsState } from '../books/distributionModel';
import { authorRoyaltyView } from '../royalties/royaltyModel';
import type { RoyaltyState } from '../royalties/royaltyModel';
import { authorSupportView, states as supportStates } from '../support/supportModel';
import type { SupportState } from '../support/supportModel';
import { money } from '../../domain/workspace';

export default function AuthorJourneyPreview({
  project: p,
  authorName,
  authorEmail,
  agreements,
  ops,
  royalties,
  support,
  standalone = false,
}: {
  project: Project;
  authorName?: string;
  authorEmail?: string;
  agreements: AgreementState;
  ops?: OpsState;
  royalties?: RoyaltyState;
  support: SupportState;
  standalone?: boolean;
}) {
  const docs = authorAgreementView(agreements, p.authorId, p.id);
  const fullAgreement = currentAgreement(agreements, p.id);
  const proofs = currentProofs(p);

  return (
    <div className="journey-preview">
      {!standalone && (
        <p className="notice crm-notice">
          Admin preview of author-facing publishing milestones, agreements, proofs, editions, copies, royalties, and support.
        </p>
      )}
      <h3>Your publishing journey</h3>
      <div className="agreement-snapshot">
        <strong>{p.title}</strong>
        <p>
          {p.plan.name} · {projectStatus(p)}
        </p>
        <small>Target date: {p.target || 'Not confirmed'}</small>
      </div>

      <h3>What needs your attention</h3>
      {docs
        .filter((d) => d.statusKey === 'draft_link_created' || d.statusKey === 'approved_by_admin')
        .map((d) => (
          <div className="project-item" key={d.id}>
            <div>
              <strong>
                {d.statusKey === 'draft_link_created'
                  ? 'Review & confirm publishing agreement'
                  : 'Sign approved publishing agreement'}
              </strong>
              <small>{d.status}</small>
            </div>
          </div>
        ))}
      {proofs
        .filter((x) => x.state === 'pending')
        .map((x) => {
          const v = p.versions.find((v) => v.id === x.versionId);
          return (
            <div className="project-item" key={x.versionId}>
              <div>
                <strong>Review {v ? fileKinds[v.kind] : 'proof'}</strong>
                <small>
                  {v?.name} · version {v?.number}
                </small>
              </div>
            </div>
          );
        })}
      {docs.every((d) => d.statusKey !== 'draft_link_created' && d.statusKey !== 'approved_by_admin') &&
        !proofs.some((x) => x.state === 'pending') && (
          <p className="muted">No agreement or proof review currently pending.</p>
        )}

      <h3>Publishing agreement</h3>
      {docs.length ? (
        docs.map((d) => (
          <div className="agreement-snapshot" key={d.id}>
            <div className="ag-snap-header">
              <div>
                <strong>
                  {d.terms.templateName} · {d.status}
                </strong>
                <small>
                  {d.id} · Revision {d.revision} · Print {d.terms.royaltyPrintPct}% / Ebook{' '}
                  {d.terms.royaltyEbookPct}% · {d.terms.authorCopiesIncluded} author copies
                </small>
              </div>
              {fullAgreement && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() =>
                    void import('./agreementPdf').then(({ downloadAgreementPdf }) =>
                      downloadAgreementPdf(fullAgreement, p, authorName ?? p.authorId),
                    )
                  }
                >
                  <Download size={14} /> PDF
                </button>
              )}
            </div>
            <p className="ag-rights-line">{rightsLabels[d.terms.rightsType]}</p>
            <p>{d.scope}</p>
            {d.execution?.verificationCode && (
              <small className="ag-verified-inline">
                <ShieldCheck size={13} /> Executed by {d.execution.authorSignerName} · Code:{' '}
                <code>{d.execution.verificationCode}</code>
              </small>
            )}
          </div>
        ))
      ) : (
        <p className="muted">Agreement not prepared yet.</p>
      )}

      {ops && (
        <>
          <h3>Author copies &amp; delivery</h3>
          {authorFulfillment(ops, { invoices: [], entries: [] }, p, p.authorId).map((o) => (
            <div className="agreement-snapshot" key={o.id}>
              <strong>
                {o.id} · {o.kind === 'included' ? 'Included copies' : 'Additional copies'}
              </strong>
              <p>
                {o.quantity} allocated · {o.dispatched} dispatched · {o.delivered} delivered
              </p>
              {o.shipments.map((s) => (
                <small key={s.id}>
                  {s.quantity} copies · {s.state.replaceAll('_', ' ')} · {s.courier} {s.tracking}
                </small>
              ))}
            </div>
          ))}
          {!authorFulfillment(ops, { invoices: [], entries: [] }, p, p.authorId).length && (
            <p className="muted">No author copy dispatches recorded yet.</p>
          )}
        </>
      )}

      {royalties && (
        <>
          <h3>Sales &amp; royalties</h3>
          {authorRoyaltyView(royalties, p.authorId, p.id).map((r) => (
            <div className="agreement-snapshot" key={r.id}>
              <strong>
                {r.period} · {r.channel} · {r.status}
              </strong>
              <p>
                {r.units} net copies · {money(r.netRate)} per copy · Royalty {money(r.amount)}
              </p>
              {r.settlements.map((e, i) => (
                <small key={i}>
                  {e.action === 'settled' ? 'Settlement' : 'Settlement reversed'} · {money(e.amount)} ·{' '}
                  {new Date(e.at).toLocaleDateString()}
                </small>
              ))}
            </div>
          ))}
          {!authorRoyaltyView(royalties, p.authorId, p.id).length && (
            <p className="muted">No royalty statements published yet.</p>
          )}
        </>
      )}

      <h3>Support requests</h3>
      {authorSupportView(support, p.authorId, p.id).map((t) => (
        <div className="agreement-snapshot" key={t.id}>
          <strong>
            {t.subject} · {supportStates[t.state]}
          </strong>
          {t.messages.map((m) => (
            <p key={m.id}>
              {m.from === 'Author' ? 'You' : 'Astralink support'}: {m.text}
            </p>
          ))}
        </div>
      ))}
      {!authorSupportView(support, p.authorId, p.id).length && (
        <p className="muted">No project support requests yet.</p>
      )}

      <h3>Book editions</h3>
      {p.editions.length ? (
        p.editions.map((e) => (
          <div className="project-item" key={e.id}>
            <div>
              <strong>
                {formats[e.format]} · {e.language}
              </strong>
              <small>ISBN {e.isbnStatus === 'reviewed_demo' ? 'reviewed' : 'not yet reviewed'}</small>
            </div>
          </div>
        ))
      ) : (
        <p className="muted">Editions will appear here when prepared.</p>
      )}
      <p className="muted">Only author-facing fields are shown. Internal tasks and staff notes are omitted.</p>
    </div>
  );
}
