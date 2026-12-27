import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  resubmitReturnedCanonicalRequest,
  type CanonicalRequestStatus,
  type CanonicalRequestTarget,
} from '../../features/agreements/canonicalRequestClient';

const fieldClass =
  'mt-1 block w-full min-h-10 rounded-xl border border-[#DCE5F2] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0A2A66] focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/15';

export function ReturnedRequestNoticeAndResubmit({
  user,
  target,
  request,
  onResubmitted,
}: {
  user: User;
  target: Pick<CanonicalRequestTarget, 'apiUrl'>;
  request: CanonicalRequestStatus;
  onResubmitted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [bookTitle, setBookTitle] = useState(request.bookTitle);
  const [authorName, setAuthorName] = useState(request.authorName ?? '');
  const [authorPhone, setAuthorPhone] = useState(request.authorPhone ?? '');
  const [requirements, setRequirements] = useState(request.customRequirements ?? '');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  if (!request.returnedNote || request.requestRevision == null) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || request.requestRevision == null) return;
    setBusy(true);
    setError('');
    try {
      const token = await user.getIdToken();
      await resubmitReturnedCanonicalRequest(target, token, request.agreementId, {
        expectedRevision: request.requestRevision,
        bookTitle: bookTitle.trim(),
        ...(request.identityLocked ? {} : { authorName: authorName.trim() }),
        authorPhone: authorPhone.trim(),
        customRequirements: requirements.trim(),
        ...(reply.trim() ? { authorReply: reply.trim() } : {}),
      });
      setDone(true);
      setOpen(false);
      onResubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resubmit right now. Please retry.');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <p role="status" className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-xs font-medium text-[#166534]">
        Updated request sent back to our publishing team.
      </p>
    );
  }

  return (
    <div className="mt-3 space-y-2.5 rounded-xl border border-[#E6C5AE] bg-[#FDF5EF] p-3.5 text-sm text-[#7C3A16]">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#9A4B1E]">
          Changes requested by publishing team
        </p>
        <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[#5C2D12]">
          {request.returnedNote}
        </p>
      </div>

      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-9 items-center justify-center rounded-lg bg-[#0A2A66] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#14377A] cursor-pointer"
        >
          Edit &amp; resubmit request
        </button>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 border-t border-[#EED3BE] pt-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-[#0F172A]">
              Book title
              <input
                required
                maxLength={240}
                value={bookTitle}
                onChange={(e) => setBookTitle(e.target.value)}
                className={fieldClass}
              />
            </label>
            <label className="block text-xs font-medium text-[#0F172A]">
              <span className="inline-flex items-center gap-1.5">
                Full legal name
                {request.identityLocked && (
                  <span className="rounded-full bg-[#EEF3FB] px-1.5 py-0.5 text-[10px] font-semibold text-[#0A2A66]">
                    Linked
                  </span>
                )}
              </span>
              <input
                required
                maxLength={160}
                readOnly={Boolean(request.identityLocked)}
                value={authorName}
                onChange={(e) => {
                  if (!request.identityLocked) setAuthorName(e.target.value);
                }}
                className={
                  fieldClass +
                  (request.identityLocked ? ' cursor-not-allowed bg-[#F8FAFC] text-[#64748B]' : '')
                }
              />
            </label>
            <label className="block text-xs font-medium text-[#0F172A]">
              Mobile number
              <input
                maxLength={24}
                value={authorPhone}
                onChange={(e) => setAuthorPhone(e.target.value)}
                className={fieldClass}
              />
            </label>
            <label className="block text-xs font-medium text-[#0F172A]">
              Reply to publishing team <span className="font-normal text-[#64748B]">(optional)</span>
              <input
                maxLength={1500}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="Note about what you updated"
                className={fieldClass}
              />
            </label>
          </div>
          <label className="block text-xs font-medium text-[#0F172A]">
            Other requirements <span className="font-normal text-[#64748B]">(optional)</span>
            <textarea
              rows={2}
              maxLength={2000}
              value={requirements}
              onChange={(e) => setRequirements(e.target.value)}
              className={fieldClass}
            />
          </label>
          {error && (
            <p role="alert" className="text-xs font-medium text-[#B42318]">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-9 items-center justify-center rounded-lg bg-[#0A2A66] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#14377A] disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Resubmitting…' : 'Resubmit request'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setOpen(false)}
              className="inline-flex min-h-9 items-center justify-center rounded-lg border border-[#DCE5F2] bg-white px-3 py-1.5 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
