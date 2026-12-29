import { useEffect, useMemo, useRef, useState, type FormEvent, type ChangeEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Camera,
  ChevronDown,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  Globe,
  Landmark,
  MapPin,
  Save,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react';
import {
  SOCIAL_FIELDS,
  bankChanged,
  buildAuthorPatch,
  canEditAuthorProfile,
  isSafeProfilePhoto,
  maskPanNumber,
  maskPayoutAccount,
  readAccountAuthorProfile,
  saveAccountAuthorProfile,
  type AuthorDraft,
  type AuthorField,
  type AuthorProfile,
  type AuthorProfileBadge,
  type BankField,
  type SocialField,
} from '../../features/account/accountAuthorProfileClient';
import {
  INDIA_STATES,
  composeStructuredAddress,
  getDistrictsForState,
} from '../../lib/indiaLocations';
import { VALID_IFSC_RE, lookupIfscDetails } from '../../lib/ifscLookup';
import { AstralinkLoader, AstralinkBusyIcon } from '../common/AstralinkLoader';

const panel = 'group rounded-xl border border-[#E5E9F0] bg-white p-4 sm:p-5';
const summary =
  'flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-[14.5px] font-semibold text-[#0F172A] [&::-webkit-details-marker]:hidden';
const input =
  'w-full min-h-[42px] rounded-lg border border-[#D8E0EA] bg-white px-3 py-2 text-base sm:text-[13.5px] text-[#0F172A] placeholder:text-[#94A3B8] transition-colors focus:border-[#0A2A66] focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/15 disabled:bg-[#F5F7FA] disabled:text-[#64748B]';
const action =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#D8E0EA] bg-white px-3.5 py-2 text-[13px] font-semibold text-[#0A2A66] transition-colors hover:bg-[#F8FAFC] focus-visible:outline-2 focus-visible:outline-[#0A2A66] disabled:opacity-50 cursor-pointer';

const bankStatuses: Record<string, string> = {
  not_provided: 'Not provided',
  pending_verification: 'Pending verification',
  reverification_required: 'Reverification required',
  verified: 'Verified',
};

const socialLabels: Record<SocialField, { label: string; placeholder: string }> = {
  website: { label: 'Website', placeholder: 'https://yourwebsite.com' },
  instagram: { label: 'Instagram', placeholder: 'https://instagram.com/yourhandle' },
  linkedin: { label: 'LinkedIn', placeholder: 'https://linkedin.com/in/yourprofile' },
  goodreads: { label: 'Goodreads', placeholder: 'https://goodreads.com/author/...' },
};

const OTHER_DISTRICT_VALUE = '__other__';

function badgeStyle(tone: AuthorProfileBadge['tone']): string {
  switch (tone) {
    case 'success':
      return 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]';
    case 'info':
      return 'border-[#C7D7F5] bg-[#EFF4FF] text-[#0A2A66]';
    case 'copper':
      return 'border-[#E6C5AE] bg-[#FDF5EF] text-[#9A4B1E]';
    case 'warning':
      return 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]';
    case 'danger':
      return 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]';
    default:
      return 'border-[#E2E6EC] bg-[#F8FAFC] text-[#53647C]';
  }
}

function BadgeIcon({ badge }: { badge: AuthorProfileBadge }) {
  if (badge.id === 'publishing_status') {
    if (badge.label === 'Published Author') return <Award size={14} aria-hidden="true" />;
    if (badge.label === 'Contracted Author') return <BookOpen size={14} aria-hidden="true" />;
    return <Sparkles size={14} aria-hidden="true" />;
  }
  if (badge.id === 'bank_verification') {
    if (badge.tone === 'success') return <ShieldCheck size={14} aria-hidden="true" />;
    if (badge.tone === 'danger') return <AlertTriangle size={14} aria-hidden="true" />;
    if (badge.tone === 'warning') return <Clock size={14} aria-hidden="true" />;
    return <Landmark size={14} aria-hidden="true" />;
  }
  return <FileCheck2 size={14} aria-hidden="true" />;
}

function computeDraftPercent(draft: AuthorDraft | null): number {
  if (!draft) return 0;
  let score = 0;
  if (draft.name.trim() && draft.portalEmail.trim()) score += 15;
  if (draft.mobileNumber.trim()) score += 15;
  if (draft.addressLine.trim()) score += 10;
  if (draft.state.trim() && draft.district.trim()) score += 10;
  if (/^[1-9][0-9]{5}$/.test(draft.pinCode.trim())) score += 5;
  const hasFullBank = Boolean(
    draft.bankDetails.accountHolderName.trim() &&
      draft.bankDetails.bankName.trim() &&
      draft.bankDetails.accountNumber.trim() &&
      draft.bankDetails.ifscCode.trim(),
  );
  if (hasFullBank || draft.bankDetails.upiId.trim()) score += 25;
  if (draft.bio.trim().length >= 15) score += 12;
  if (draft.photo) score += 8;
  return Math.min(100, score);
}

/** Same page as billing, but the canonical author endpoint remains the sole owner of payout and publishing data. */
export function AccountAuthorProfile({
  user,
  apiOrigin,
  fallbackHref,
  onSaved,
}: {
  onSaved?: () => void;
  user: User;
  apiOrigin: string | null;
  fallbackHref: string;
}) {
  const [profile, setProfile] = useState<AuthorProfile | null>(null);
  const [draft, setDraft] = useState<AuthorDraft | null>(null);
  const [customDistrictMode, setCustomDistrictMode] = useState(false);
  const [showAccountNumber, setShowAccountNumber] = useState(false);
  const [ifscHint, setIfscHint] = useState('');
  const currentIfsc = draft?.bankDetails.ifscCode ?? '';

  useEffect(() => {
    const code = currentIfsc.trim().toUpperCase();
    if (!VALID_IFSC_RE.test(code)) {
      setIfscHint('');
      return;
    }
    let cancelled = false;
    setIfscHint('Detecting bank & branch…');
    void lookupIfscDetails(code, apiOrigin).then((res) => {
      if (cancelled || !res) {
        if (!cancelled) setIfscHint('');
        return;
      }
      setDraft((old) =>
        old
          ? {
              ...old,
              bankDetails: {
                ...old.bankDetails,
                bankName: res.bankName || old.bankDetails.bankName,
                branchName: res.branchName || old.bankDetails.branchName,
              },
            }
          : old,
      );
      setIfscHint(
        res.branchName ? `Auto-filled: ${res.bankName} · ${res.branchName}` : `Auto-filled: ${res.bankName}`,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [currentIfsc, apiOrigin]);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [bankConsent, setBankConsent] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const saveLock = useRef(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const completionPercent = useMemo(() => computeDraftPercent(draft), [draft]);

  useEffect(() => {
    const controller = new AbortController();
    setProfile(null);
    setDraft(null);
    setCustomDistrictMode(false);
    setError('');
    setNotice('');
    setBankConsent(false);
    if (!apiOrigin) {
      setLoading(false);
      setError('Publishing profile connection is unavailable.');
      return;
    }
    setLoading(true);
    void user
      .getIdToken()
      .then((token) => readAccountAuthorProfile(apiOrigin, token, controller.signal))
      .then((value) => {
        if (!controller.signal.aborted) {
          setProfile(value);
          setDraft(value.draft);
          const known = getDistrictsForState(value.draft.state);
          setCustomDistrictMode(
            Boolean(value.draft.state && value.draft.district && !known.includes(value.draft.district)),
          );
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setError(err instanceof Error ? err.message : 'Author profile unavailable.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [apiOrigin, user, retry]);

  const changed = Boolean(profile && draft && Object.keys(buildAuthorPatch(profile.draft, draft)).length);
  const bankDirty = Boolean(profile && draft && bankChanged(profile.draft.bankDetails, draft.bankDetails));

  const stateDistricts = useMemo(
    () => (draft?.state ? getDistrictsForState(draft.state) : []),
    [draft?.state],
  );
  const addressPreview = useMemo(
    () =>
      draft
        ? composeStructuredAddress({
            addressLine: draft.addressLine,
            city: draft.city,
            district: draft.district,
            state: draft.state,
            pinCode: draft.pinCode,
          })
        : { address: '', location: '' },
    [draft],
  );

  function field(key: AuthorField, value: string) {
    setDraft((old) => (old ? { ...old, [key]: value } : old));
    setNotice('');
  }

  function bankField(key: BankField, value: string) {
    setDraft((old) =>
      old
        ? {
            ...old,
            bankDetails: {
              ...old.bankDetails,
              [key]: key === 'ifscCode' ? value.toUpperCase() : value,
            },
          }
        : old,
    );
    setBankConsent(false);
    setNotice('');
  }

  function socialField(key: SocialField, value: string) {
    setDraft((old) =>
      old ? { ...old, socialLinks: { ...old.socialLinks, [key]: value } } : old,
    );
    setNotice('');
  }

  async function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    if (
      !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type) ||
      file.size > 5 * 1024 * 1024 ||
      file.size <= 0
    ) {
      setError('Choose a JPG, PNG, WebP or AVIF photograph up to 5 MB.');
      event.target.value = '';
      return;
    }
    setPhotoBusy(true);
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(Error('Unable to read this photograph.'));
        img.src = url;
      });
      if (!img.naturalWidth || !img.naturalHeight) throw Error('Invalid photograph.');
      const scale = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw Error('Unable to prepare photograph.');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
      let photo = canvas.toDataURL('image/jpeg', 0.85);
      for (let quality = 0.75; photo.length > 700000 && quality >= 0.35; quality -= 0.1) {
        photo = canvas.toDataURL('image/jpeg', quality);
      }
      if (photo.length > 700000 || !isSafeProfilePhoto(photo)) {
        throw Error('Photograph is too large after optimization. Choose a smaller image.');
      }
      setDraft((old) => (old ? { ...old, photo } : old));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to prepare photograph.');
    } finally {
      URL.revokeObjectURL(url);
      setPhotoBusy(false);
      if (photoInput.current) photoInput.current.value = '';
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!profile || !draft || !apiOrigin || !canEditAuthorProfile(profile) || saveLock.current || photoBusy)
      return;
    const patch = buildAuthorPatch(profile.draft, draft);
    if (!Object.keys(patch).length) return;
    if (!draft.name.trim()) {
      setError('Enter your publishing name.');
      return;
    }
    if (patch.pinCode && !/^[1-9][0-9]{5}$/.test(patch.pinCode)) {
      setError('Enter a valid 6-digit Indian PIN code.');
      return;
    }
    if (patch.panNumber && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(patch.panNumber)) {
      setError('Enter a valid 10-character PAN number (e.g. ABCDE1234F).');
      return;
    }
    if (patch.bankDetails) {
      if (!bankConsent) {
        setError('Confirm the payout detail changes before saving.');
        return;
      }
      if (patch.bankDetails.ifscCode && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(patch.bankDetails.ifscCode)) {
        setError('Enter a valid 11-character IFSC code.');
        return;
      }
    }
    saveLock.current = true;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const token = await user.getIdToken();
      const result = await saveAccountAuthorProfile(apiOrigin, token, profile, patch);
      onSaved?.();
      setProfile(result.profile);
      setDraft(result.profile.draft);
      setBankConsent(false);
      setNotice(
        result.bankVerificationInvalidated
          ? 'Author profile saved. Updated payout details require verification before royalty settlement.'
          : 'Author profile saved.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save author profile.');
    } finally {
      setBusy(false);
      saveLock.current = false;
    }
  }

  const fallback = (
    <a
      href={fallbackHref}
      className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-[#53647C] hover:text-[#0A2A66] hover:underline"
    >
      Open publishing profile <ExternalLink size={14} aria-hidden="true" />
    </a>
  );

  const displayAuthorName =
    draft?.name?.trim() || profile?.draft.name?.trim() || user.displayName?.trim() || 'Author Profile';
  const displayAuthorEmail =
    draft?.portalEmail?.trim() || profile?.draft.portalEmail?.trim() || user.email || '';

  return (
    <section
      id="author-setup"
      tabIndex={-1}
      className="scroll-mt-24 space-y-5"
      aria-label="Author profile"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
        <div>
          <h2 className="text-[22px] font-bold tracking-[-0.025em] text-[#0F172A] sm:text-[26px]">
            My Profile
          </h2>
          <p className="mt-0.5 text-[13.5px] text-[#64748B]">
            Your publishing identity, address, author bio, and royalty payout details.
          </p>
        </div>
      </div>

      {/* Unified Minimalist Identity Hero Card: Avatar + Name + Badges + Inline Progress */}
      {profile && draft && (
        <div className="rounded-xl border border-[#E5E9F0] bg-white p-4 sm:p-5 space-y-4">
          <div className="flex items-start gap-4">
            <div className="relative shrink-0">
              <span className="relative grid size-[68px] sm:size-[76px] shrink-0 place-items-center overflow-hidden rounded-full border border-[#E5E9F0] bg-[#EBF1FA] text-[#0A2A66]">
                <UserRound size={26} aria-hidden="true" />
                {draft.photo && isSafeProfilePhoto(draft.photo) && (
                  <img
                    key={draft.photo}
                    src={draft.photo}
                    alt="Author photograph preview"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 h-full w-full object-cover"
                    onError={(event) => {
                      event.currentTarget.hidden = true;
                    }}
                  />
                )}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                className="sr-only"
                ref={photoInput}
                onChange={(event) => void selectPhoto(event)}
                tabIndex={-1}
                aria-label="Choose author photograph"
              />
              {canEditAuthorProfile(profile) && (
                <button
                  type="button"
                  disabled={busy || photoBusy}
                  onClick={() => photoInput.current?.click()}
                  aria-label={draft.photo ? 'Replace photograph' : 'Upload photograph'}
                  title={draft.photo ? 'Replace photograph' : 'Upload photograph'}
                  className="absolute -bottom-0.5 -right-0.5 flex size-8 items-center justify-center rounded-full border-2 border-white bg-[#0A2A66] text-white shadow-sm transition-transform hover:scale-105 cursor-pointer disabled:opacity-50"
                >
                  <Camera size={14} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h3 className="truncate text-[18px] font-semibold tracking-[-0.015em] text-[#0F172A] sm:text-[20px]">
                  {displayAuthorName}
                </h3>
                {draft.penName.trim() && (
                  <span className="truncate text-[13px] text-[#64748B]">
                    · {draft.penName.trim()}
                  </span>
                )}
              </div>
              {displayAuthorEmail && (
                <p className="truncate text-[13px] text-[#64748B]">{displayAuthorEmail}</p>
              )}
              {canEditAuthorProfile(profile) && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={busy || photoBusy}
                    onClick={() => photoInput.current?.click()}
                    className="text-[12.5px] font-semibold text-[#0A2A66] hover:underline cursor-pointer disabled:opacity-50"
                  >
                    {draft.photo ? 'Change photo' : 'Add photo'}
                  </button>
                  {draft.photo && (
                    <button
                      type="button"
                      disabled={busy || photoBusy}
                      onClick={() => setDraft((old) => (old ? { ...old, photo: null } : old))}
                      className="text-[12.5px] font-medium text-[#64748B] hover:text-[#991B1B] cursor-pointer disabled:opacity-50"
                    >
                      Remove
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-[#EEF1F6] pt-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Author status badges">
              {profile.badges.map((badge) => (
                <span
                  key={badge.id}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold ${badgeStyle(badge.tone)}`}
                >
                  <BadgeIcon badge={badge} />
                  {badge.label}
                </span>
              ))}
            </div>
            <div className="w-full shrink-0 space-y-1.5 sm:w-52">
              <div className="flex items-baseline justify-between gap-2 text-[12px]">
                <span className="font-medium text-[#64748B]">Profile complete</span>
                <span
                  className={`font-semibold tabular-nums ${
                    completionPercent === 100 ? 'text-[#166534]' : 'text-[#0A2A66]'
                  }`}
                >
                  {completionPercent}%
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Author profile completion"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={completionPercent}
                className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5EAF2]"
              >
                <div
                  style={{ width: `${completionPercent}%` }}
                  className={`h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none ${
                    completionPercent === 100 ? 'bg-[#166534]' : 'bg-[#0A2A66]'
                  }`}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {loading && <AstralinkLoader label="Loading author profile…" />}
      {error && (
        <div role="alert" className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm font-medium text-[#991B1B]">
          {error}
        </div>
      )}
      {notice && (
        <p role="status" className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm font-medium text-[#166534]">
          {notice}
        </p>
      )}
      {!loading && !profile && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={action} onClick={() => setRetry((value) => value + 1)}>
            Try again
          </button>
          {fallback}
        </div>
      )}
      {profile && !canEditAuthorProfile(profile) && (
        <div className={panel}>
          <p className="text-sm text-[#53647C]">
            Author details require an active publishing account.
          </p>
          {fallback}
        </div>
      )}
      {profile && draft && canEditAuthorProfile(profile) && (
        <form
          className="space-y-3.5"
          onSubmit={save}
          onInvalidCapture={(event) => {
            if (event.target instanceof HTMLElement) {
              const details = event.target.closest('details');
              if (details) details.open = true;
            }
          }}
        >
          <fieldset disabled={busy || photoBusy} className="space-y-3.5">
            {/* 1. Identity & Contact */}
            <details open className={panel}>
              <summary className={summary}>
                Publishing identity &amp; contact <ChevronDown size={16} className="text-[#64748B] transition-transform group-open:rotate-180" />
              </summary>
              <div className="grid gap-4 pt-3 sm:grid-cols-2">
                <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                  <span>Publishing name</span>
                  <input
                    className={input}
                    required
                    maxLength={120}
                    value={draft.name}
                    onChange={(e) => field('name', e.target.value)}
                  />
                </label>
                <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                  <span>Pen name (optional)</span>
                  <input
                    className={input}
                    maxLength={120}
                    value={draft.penName}
                    onChange={(e) => field('penName', e.target.value)}
                  />
                </label>
                <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                  <span>Author contact email</span>
                  <input
                    className={input}
                    type="email"
                    maxLength={160}
                    value={draft.portalEmail}
                    onChange={(e) => field('portalEmail', e.target.value)}
                  />
                </label>
                <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                  <span>Mobile number</span>
                  <input
                    className={input}
                    type="tel"
                    maxLength={30}
                    value={draft.mobileNumber}
                    onChange={(e) => field('mobileNumber', e.target.value)}
                  />
                </label>
                <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                  <span>WhatsApp (optional)</span>
                  <input
                    className={input}
                    type="tel"
                    maxLength={30}
                    value={draft.whatsappNumber}
                    onChange={(e) => field('whatsappNumber', e.target.value)}
                  />
                </label>
              </div>
              <p className="mt-3 text-xs text-[#53647C]">
                Changes here do not change your verified sign-in identity or issued invoices.
              </p>
            </details>

            {/* 3. Structured Address (State -> District) */}
            <details open={profile.completion.sections?.personal === false} className={panel}>
              <summary className={summary}>
                <span className="inline-flex items-center gap-2">
                  <MapPin size={16} aria-hidden="true" />
                  Address
                </span>
                <ChevronDown size={16} />
              </summary>
              <div className="grid gap-4 pt-3 sm:grid-cols-2">
                <label className="block space-y-1.5 text-xs font-medium text-[#53647C] sm:col-span-2">
                  <span>House / street address &amp; locality</span>
                  <input
                    className={input}
                    maxLength={240}
                    value={draft.addressLine}
                    onChange={(e) => field('addressLine', e.target.value)}
                    placeholder="House/Flat No., Street, Colony or Locality"
                  />
                </label>

                <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                  <span>State / Union Territory</span>
                  <select
                    aria-label="State or Union Territory"
                    className={input}
                    value={draft.state}
                    onChange={(e) => {
                      const nextState = e.target.value;
                      setCustomDistrictMode(false);
                      setDraft((old) =>
                        old ? { ...old, state: nextState, district: '' } : old,
                      );
                      setNotice('');
                    }}
                  >
                    <option value="">Select state or UT</option>
                    {INDIA_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                  <span>District</span>
                  <select
                    aria-label="District"
                    className={input}
                    disabled={!draft.state}
                    value={customDistrictMode ? OTHER_DISTRICT_VALUE : draft.district}
                    onChange={(e) => {
                      if (e.target.value === OTHER_DISTRICT_VALUE) {
                        setCustomDistrictMode(true);
                        field('district', '');
                      } else {
                        setCustomDistrictMode(false);
                        field('district', e.target.value);
                      }
                    }}
                  >
                    <option value="">
                      {draft.state ? 'Select district' : 'Select state first'}
                    </option>
                    {stateDistricts.map((dist) => (
                      <option key={dist} value={dist}>
                        {dist}
                      </option>
                    ))}
                    {draft.state && <option value={OTHER_DISTRICT_VALUE}>Other district</option>}
                  </select>
                </label>

                {customDistrictMode && (
                  <label className="block space-y-1.5 text-xs font-medium text-[#53647C] sm:col-span-2">
                    <span>Specify district</span>
                    <input
                      className={input}
                      maxLength={80}
                      value={draft.district}
                      onChange={(e) => field('district', e.target.value)}
                      placeholder="Enter your district name"
                    />
                  </label>
                )}

                <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                  <span>City / Town (optional)</span>
                  <input
                    className={input}
                    maxLength={80}
                    value={draft.city}
                    onChange={(e) => field('city', e.target.value)}
                  />
                </label>

                <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                  <span>PIN code</span>
                  <input
                    className={input}
                    inputMode="numeric"
                    maxLength={6}
                    value={draft.pinCode}
                    onChange={(e) =>
                      field('pinCode', e.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    placeholder="6-digit PIN code"
                  />
                </label>

                {addressPreview.address && (
                  <p className="rounded-lg border border-[#E2E6EC] bg-[#F8F9FB] px-3 py-2 text-xs text-[#53647C] sm:col-span-2">
                    <span className="font-semibold text-[#0A2A66]">Formatted address: </span>
                    {addressPreview.address}
                  </p>
                )}
              </div>
            </details>

            {/* 4. Links */}
            <details className={panel}>
              <summary className={summary}>
                <span className="inline-flex items-center gap-2">
                  <Globe size={16} aria-hidden="true" />
                  Author website &amp; social links
                </span>
                <span className="flex items-center gap-2 text-xs font-normal text-[#53647C]">
                  Optional <ChevronDown size={16} />
                </span>
              </summary>
              <div className="grid gap-4 pt-3 sm:grid-cols-2">
                {SOCIAL_FIELDS.map((key) => (
                  <label
                    key={key}
                    className="block space-y-1.5 text-xs font-medium text-[#53647C]"
                  >
                    <span>{socialLabels[key].label}</span>
                    <input
                      className={input}
                      type="url"
                      maxLength={240}
                      value={draft.socialLinks[key]}
                      onChange={(e) => socialField(key, e.target.value)}
                      placeholder={socialLabels[key].placeholder}
                    />
                  </label>
                ))}
              </div>
            </details>

            {/* 5. Biography */}
            <details className={panel}>
              <summary className={summary}>
                Author biography{' '}
                <span className="flex items-center gap-2 text-xs font-normal text-[#53647C]">
                  Optional <ChevronDown size={16} />
                </span>
              </summary>
              <label className="block space-y-1.5 pt-3">
                <span className="sr-only">Author biography</span>
                <textarea
                  className={input}
                  rows={5}
                  maxLength={4000}
                  value={draft.bio}
                  onChange={(e) => field('bio', e.target.value)}
                  placeholder="Tell readers a little about yourself."
                />
                <span className="block text-right text-xs text-[#53647C]">
                  {draft.bio.length}/4000
                </span>
              </label>
            </details>

            {/* 6. Royalty Bank & Tax Details */}
            <details open={profile.completion.sections?.bank === false} className={panel}>
              <summary className={summary}>
                Royalty bank &amp; tax details{' '}
                <span className="flex items-center gap-2 text-xs font-normal text-[#53647C]">
                  {bankStatuses[profile.bankVerification.status] || 'Status unavailable'}{' '}
                  <ChevronDown size={16} />
                </span>
              </summary>
              <div className="space-y-3 pt-3">
                <p className="flex items-center gap-2 text-xs text-[#53647C]">
                  <ShieldCheck size={16} aria-hidden="true" /> Private payout information. Account:{' '}
                  {maskPayoutAccount(profile.draft.bankDetails.accountNumber)}
                  {profile.draft.panNumber
                    ? ` · PAN: ${maskPanNumber(profile.draft.panNumber)}`
                    : ''}
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                    <span>Account holder name</span>
                    <input
                      className={input}
                      maxLength={120}
                      value={draft.bankDetails.accountHolderName}
                      onChange={(e) => bankField('accountHolderName', e.target.value)}
                    />
                  </label>
                  <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                    <span>Bank name</span>
                    <input
                      className={input}
                      maxLength={120}
                      value={draft.bankDetails.bankName}
                      onChange={(e) => bankField('bankName', e.target.value)}
                    />
                  </label>
                  <div className="space-y-1.5 text-xs font-medium text-[#53647C]">
                    <label htmlFor="account-bank-account-number" className="block">
                      Account number
                    </label>
                    <div className="relative">
                      <input
                        id="account-bank-account-number"
                        className={`${input} pr-11 font-mono`}
                        type={showAccountNumber ? 'text' : 'password'}
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={40}
                        value={draft.bankDetails.accountNumber}
                        onChange={(e) => bankField('accountNumber', e.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => setShowAccountNumber((v) => !v)}
                        aria-label={showAccountNumber ? 'Hide account number' : 'Show account number'}
                        className="absolute right-1.5 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-[#53647C] hover:bg-[#F3F5F8] hover:text-[#0A2A66] focus-visible:outline-2 focus-visible:outline-[#0A2A66]"
                      >
                        {showAccountNumber ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                      </button>
                    </div>
                  </div>
                  <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                    <span>IFSC code (Auto-fills Bank &amp; Branch)</span>
                    <input
                      className={input}
                      maxLength={11}
                      placeholder="e.g. SBIN0001234"
                      value={draft.bankDetails.ifscCode}
                      onChange={(e) =>
                        bankField(
                          'ifscCode',
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11),
                        )
                      }
                    />
                    {ifscHint && (
                      <span className="block text-[11px] font-medium text-[#166534]">
                        {ifscHint}
                      </span>
                    )}
                  </label>
                  <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                    <span>Account type</span>
                    <select
                      className={input}
                      value={draft.bankDetails.accountType || 'Savings'}
                      onChange={(e) => bankField('accountType', e.target.value)}
                    >
                      <option value="Savings">Savings</option>
                      <option value="Current">Current</option>
                    </select>
                  </label>
                  <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                    <span>Branch name (optional)</span>
                    <input
                      className={input}
                      maxLength={120}
                      value={draft.bankDetails.branchName}
                      onChange={(e) => bankField('branchName', e.target.value)}
                    />
                  </label>
                  <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                    <span>UPI ID (optional)</span>
                    <input
                      className={input}
                      maxLength={100}
                      value={draft.bankDetails.upiId}
                      onChange={(e) => bankField('upiId', e.target.value)}
                    />
                  </label>
                  <label className="block space-y-1.5 text-xs font-medium text-[#53647C]">
                    <span>PAN number (optional)</span>
                    <input
                      className={input}
                      autoComplete="off"
                      maxLength={10}
                      value={draft.panNumber}
                      onChange={(e) =>
                        field(
                          'panNumber',
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10),
                        )
                      }
                      placeholder="e.g. ABCDE1234F"
                    />
                  </label>
                </div>
                {bankDirty && (
                  <label className="flex items-start gap-2 rounded-lg border border-[#E2E6EC] p-3 text-sm text-[#53647C]">
                    <input
                      type="checkbox"
                      checked={bankConsent}
                      onChange={(e) => setBankConsent(e.target.checked)}
                      className="mt-1"
                    />
                    <span>
                      I confirm the updated payout details. Bank or UPI changes may require
                      verification before royalty settlement.
                    </span>
                  </label>
                )}
                <p className="text-xs text-[#53647C]">
                  {profile.bankVerification.payoutReady
                    ? 'Payout details are verified and ready according to the current server record.'
                    : 'Payout readiness depends on the server verification status.'}
                </p>
              </div>
            </details>
          </fieldset>

          <div
            className={
              changed
                ? 'sticky bottom-[76px] z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#0A2A66]/20 bg-white/95 px-4 py-3 shadow-[0_8px_24px_-8px_rgba(10,42,102,0.18)] backdrop-blur-md md:bottom-4'
                : 'flex flex-wrap items-center justify-between gap-3 pt-1'
            }
          >
            <span className="text-[13px] font-medium text-[#0A2A66]">
              {changed ? 'Unsaved profile changes' : 'All changes saved'}
            </span>
            <div className="flex flex-wrap items-center gap-2.5 ml-auto">
              <button
                type="button"
                disabled={busy || photoBusy}
                className={action}
                onClick={() => {
                  if (changed && !window.confirm('Discard unsaved author profile changes?')) return;
                  setRetry((value) => value + 1);
                }}
              >
                {changed ? 'Reset' : 'Refresh'}
              </button>
              <button
                type="submit"
                disabled={!changed || busy || photoBusy || (bankDirty && !bankConsent)}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#0A2A66] px-4 py-2 text-[13.5px] font-semibold text-white transition-colors hover:bg-[#14377A] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66] cursor-pointer"
              >
                {busy || photoBusy ? <AstralinkBusyIcon /> : <Save size={15} />}{' '}
                {busy ? 'Saving…' : photoBusy ? 'Preparing photo…' : 'Save profile'}
              </button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
