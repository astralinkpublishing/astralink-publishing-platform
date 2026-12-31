import { useEffect, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  Camera,
  CheckCircle2,
  ExternalLink,
  FileSignature,
  Globe,
  Landmark,
  LogOut,
  Mail,
  MapPin,
  Pencil,
  Phone,
  User,
} from 'lucide-react';
import type { AgreementState } from '../agreements/agreementModel';
import type { Author } from '../authors/crmModel';
import {
  bankVerificationLabel,
  hasBankDetailsProvided,
  maskAccountNumber,
  resolveBankVerificationStatus,
  toSafeAuthorDirectoryRecord,
} from '../authors/authorProfileModel';
import type { AuthorPortalProfilePatch } from '../authors/authorProfileModel';
import { publishingApiUrl } from '../../backend/publishingOperations';
import { Button, Input, Status } from '@/design-system';
import type { StatusTone } from '@/design-system';
import { cn } from '@/lib/utils';

export interface AuthorProfilePageProps {
  author: Author;
  agreements: AgreementState;
  publishedBooksCount?: number;
  initialMode?: 'view' | 'edit';
  modeRequestTick?: number;
  isAdminPreview?: boolean;
  onSignOut?: () => void;
  onSaveProfile: (
    patch: AuthorPortalProfilePatch,
  ) => Promise<{ bankVerificationInvalidated: boolean }>;
  onOpenAgreements?: () => void;
}

type EditSectionTab = 'personal' | 'bio' | 'bank';

function bankTone(status: ReturnType<typeof resolveBankVerificationStatus>): StatusTone {
  if (status === 'verified') return 'success';
  if (status === 'reverification_required') return 'danger';
  if (status === 'pending_verification') return 'warning';
  return 'neutral';
}

function readPhotoDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Choose a JPG, PNG, or WebP image.'));
      return;
    }
    if (file.size > 220_000) {
      reject(new Error('Profile photo must be under 220 KB.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Unable to read image.'));
    reader.readAsDataURL(file);
  });
}

export default function AuthorProfilePage({
  author,
  agreements,
  publishedBooksCount = 0,
  initialMode = 'view',
  modeRequestTick = 0,
  isAdminPreview = false,
  onSignOut,
  onSaveProfile,
  onOpenAgreements,
}: AuthorProfilePageProps) {
  const [mode, setMode] = useState<'view' | 'edit'>(initialMode);
  const [editTab, setEditTab] = useState<EditSectionTab>('personal');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode, modeRequestTick]);

  const safeRecord = useMemo(
    () => toSafeAuthorDirectoryRecord(author, agreements, publishedBooksCount),
    [author, agreements, publishedBooksCount],
  );
  const bankStatus = useMemo(() => resolveBankVerificationStatus(author), [author]);
  const hasBank = hasBankDetailsProvided(author.bankDetails);
  const canEdit = !isAdminPreview && safeRecord.completion.unlocked;

  const [name, setName] = useState(author.name || '');
  const [penName, setPenName] = useState(author.penName || '');
  const [roleTitle, setRoleTitle] = useState(author.title || author.role || '');
  const [mobileNumber, setMobileNumber] = useState(author.mobileNumber || '');
  const [whatsappNumber, setWhatsappNumber] = useState(author.whatsappNumber || '');
  const [addressLine, setAddressLine] = useState(author.addressLine || author.address || '');
  const [city, setCity] = useState(author.city || '');
  const [district, setDistrict] = useState(author.district || '');
  const [stateName, setStateName] = useState(author.state || '');
  const [pinCode, setPinCode] = useState(author.pinCode || '');
  const [panNumber, setPanNumber] = useState(author.panNumber || '');
  const [photo, setPhoto] = useState<string | null>(author.photo ?? null);
  const [bio, setBio] = useState(author.bio || '');
  const [website, setWebsite] = useState(author.socialLinks?.website || '');
  const [instagram, setInstagram] = useState(author.socialLinks?.instagram || '');
  const [goodreads, setGoodreads] = useState(author.socialLinks?.goodreads || '');
  const [linkedin, setLinkedin] = useState(author.socialLinks?.linkedin || '');

  const [accountHolderName, setAccountHolderName] = useState(
    author.bankDetails?.accountHolderName || author.name || '',
  );
  const [accountNumber, setAccountNumber] = useState(author.bankDetails?.accountNumber || '');
  const [ifscCode, setIfscCode] = useState(author.bankDetails?.ifscCode || '');
  const [bankName, setBankName] = useState(author.bankDetails?.bankName || '');
  const [branchName, setBranchName] = useState(author.bankDetails?.branchName || '');
  const [upiId, setUpiId] = useState(author.bankDetails?.upiId || '');
  const [ifscLookingUp, setIfscLookingUp] = useState(false);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  function resetDraftFromAuthor() {
    setName(author.name || '');
    setPenName(author.penName || '');
    setRoleTitle(author.title || author.role || '');
    setMobileNumber(author.mobileNumber || '');
    setWhatsappNumber(author.whatsappNumber || '');
    setAddressLine(author.addressLine || author.address || '');
    setCity(author.city || '');
    setDistrict(author.district || '');
    setStateName(author.state || '');
    setPinCode(author.pinCode || '');
    setPanNumber(author.panNumber || '');
    setPhoto(author.photo ?? null);
    setBio(author.bio || '');
    setWebsite(author.socialLinks?.website || '');
    setInstagram(author.socialLinks?.instagram || '');
    setGoodreads(author.socialLinks?.goodreads || '');
    setLinkedin(author.socialLinks?.linkedin || '');
    setAccountHolderName(author.bankDetails?.accountHolderName || author.name || '');
    setAccountNumber(author.bankDetails?.accountNumber || '');
    setIfscCode(author.bankDetails?.ifscCode || '');
    setBankName(author.bankDetails?.bankName || '');
    setBranchName(author.bankDetails?.branchName || '');
    setUpiId(author.bankDetails?.upiId || '');
  }

  useEffect(() => {
    resetDraftFromAuthor();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [author.id]);

  async function handleIfscChange(raw: string) {
    const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11);
    setIfscCode(cleaned);
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleaned)) return;
    const base = publishingApiUrl()?.replace(/\/+$/, '') || '';
    setIfscLookingUp(true);
    try {
      const res = await fetch(`${base}/api/v1/ifsc/${cleaned}`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const info = (await res.json()) as { bankName?: string; branchName?: string };
        if (info.bankName) setBankName(info.bankName);
        if (info.branchName) setBranchName(info.branchName);
      }
    } catch {
      // Manual entry remains available
    } finally {
      setIfscLookingUp(false);
    }
  }

  async function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const dataUrl = await readPhotoDataUrl(file);
      setPhoto(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach photo.');
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const formattedLocation = [city.trim(), stateName.trim()].filter(Boolean).join(', ');
      const payload = {
        name: name.trim() || author.name,
        penName: penName.trim(),
        title: roleTitle.trim(),
        role: roleTitle.trim(),
        mobileNumber: mobileNumber.trim(),
        whatsappNumber: whatsappNumber.trim(),
        addressLine: addressLine.trim(),
        city: city.trim(),
        district: district.trim(),
        state: stateName.trim(),
        pinCode: pinCode.trim(),
        address: [addressLine.trim(), city.trim(), stateName.trim(), pinCode.trim()]
          .filter(Boolean)
          .join(', '),
        location: formattedLocation || author.location || '',
        panNumber: panNumber.trim().toUpperCase(),
        photo,
        bio: bio.trim(),
        socialLinks: {
          ...author.socialLinks,
          website: website.trim(),
          instagram: instagram.trim(),
          goodreads: goodreads.trim(),
          linkedin: linkedin.trim(),
        },
        bankDetails: {
          ...author.bankDetails,
          accountHolderName: accountHolderName.trim(),
          accountNumber: accountNumber.trim(),
          ifscCode: ifscCode.trim().toUpperCase(),
          bankName: bankName.trim(),
          branchName: branchName.trim(),
          upiId: upiId.trim(),
        },
      };
      const result = await onSaveProfile(payload as unknown as AuthorPortalProfilePatch);
      setNotice(
        result.bankVerificationInvalidated
          ? 'Profile updated. Updated bank details queued for verification.'
          : 'Profile saved.',
      );
      setMode('view');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  }

  const initials = (author.name || 'A')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const fullAddress =
    [author.addressLine || author.address, author.city, author.district, author.state, author.pinCode]
      .filter(Boolean)
      .join(', ') || author.location || '—';

  const socialItems = [
    { label: 'Website', url: author.socialLinks?.website },
    { label: 'Instagram', url: author.socialLinks?.instagram },
    { label: 'Goodreads', url: author.socialLinks?.goodreads },
    { label: 'LinkedIn', url: author.socialLinks?.linkedin },
  ].filter((item) => Boolean(item.url?.trim()));

  const cardClass =
    'overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]';

  return (
    <div className="mx-auto w-full max-w-[980px] space-y-5" data-testid="portal-profile-view">
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-semibold text-[#991B1B]"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="flex items-center gap-1.5 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-4 py-3 text-xs font-semibold text-[#166534]"
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{notice}</span>
        </p>
      )}

      {/* ================================================================= */}
      {/* EXECUTIVE IDENTITY HEADER CARD                                    */}
      {/* ================================================================= */}
      <section className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-[#EEF3FB] via-[#F6F9FE] to-white px-5 py-5 sm:px-6">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#CBD5E1] bg-[#0A2A66] text-lg font-bold text-white shadow-xs">
              {(mode === 'edit' ? photo : author.photo) ? (
                <img
                  src={(mode === 'edit' ? photo : author.photo) ?? ''}
                  alt={author.name}
                  className="size-full object-cover"
                />
              ) : (
                <span>{initials}</span>
              )}
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-bold tracking-tight text-[#0F172A]">
                  {author.name}
                </h1>
                {!author.id.startsWith('USER-') && (
                  <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-xs font-semibold text-[#0A2A66] ring-1 ring-[#CBD5E1]">
                    {author.id}
                  </span>
                )}
                <Status
                  tone={safeRecord.completion.status === 'complete' ? 'success' : 'warning'}
                  label={`${safeRecord.progressPercent}% Complete`}
                />
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B]">
                {author.penName && <span>Pen Name: {author.penName}</span>}
                {author.portalEmail && <span>{author.portalEmail}</span>}
                {publishedBooksCount > 0 && (
                  <span>
                    {publishedBooksCount} Published {publishedBooksCount === 1 ? 'Book' : 'Books'}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mode === 'view' || !canEdit ? (
              <>
                {canEdit ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    leadingIcon={<Pencil className="size-3.5" />}
                    onClick={() => {
                      resetDraftFromAuthor();
                      setNotice('');
                      setError('');
                      setMode('edit');
                    }}
                  >
                    Edit Profile
                  </Button>
                ) : (
                  !isAdminPreview &&
                  onOpenAgreements && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      leadingIcon={<FileSignature className="size-3.5" />}
                      onClick={onOpenAgreements}
                    >
                      Open Agreement
                    </Button>
                  )
                )}
                {onSignOut && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    leadingIcon={<LogOut className="size-3.5" />}
                    onClick={onSignOut}
                  >
                    Sign Out
                  </Button>
                )}
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  resetDraftFromAuthor();
                  setError('');
                  setMode('view');
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* VIEW MODE: CLEAN READ-ONLY SUMMARY CARDS                          */}
      {/* ================================================================= */}
      {mode === 'view' || !canEdit ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className={cardClass}>
            <div className="flex items-center gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
              <User className="size-4 text-[#0A2A66]" />
              <h2 className="text-sm font-semibold text-[#0F172A]">Contact &amp; Address</h2>
            </div>
            <dl className="divide-y divide-[#EEF2F6] px-5 py-2 text-xs sm:text-[13px]">
              <div className="flex items-center justify-between gap-3 py-3">
                <dt className="flex items-center gap-1.5 text-[#64748B]">
                  <Mail className="size-3.5" /> Email
                </dt>
                <dd className="font-medium text-[#0F172A]">{author.portalEmail || '—'}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-3">
                <dt className="flex items-center gap-1.5 text-[#64748B]">
                  <Phone className="size-3.5" /> Mobile / WhatsApp
                </dt>
                <dd className="font-medium tabular-nums text-[#0F172A]">
                  {[author.mobileNumber, author.whatsappNumber]
                    .filter(Boolean)
                    .filter((v, i, arr) => arr.indexOf(v) === i)
                    .join(' · ') || '—'}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-4 py-3">
                <dt className="flex shrink-0 items-center gap-1.5 text-[#64748B]">
                  <MapPin className="size-3.5" /> Address
                </dt>
                <dd className="text-right font-medium text-[#0F172A]">{fullAddress}</dd>
              </div>
              {author.panNumber && (
                <div className="flex items-center justify-between gap-3 py-3">
                  <dt className="text-[#64748B]">PAN</dt>
                  <dd className="font-mono font-semibold text-[#0F172A]">{author.panNumber}</dd>
                </div>
              )}
            </dl>
          </section>

          <section className={cardClass}>
            <div className="flex items-center justify-between gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
              <div className="flex items-center gap-2">
                <Landmark className="size-4 text-[#0A2A66]" />
                <h2 className="text-sm font-semibold text-[#0F172A]">Bank &amp; Payout Account</h2>
              </div>
              <Status tone={bankTone(bankStatus)} label={bankVerificationLabel(bankStatus)} />
            </div>

            {hasBank ? (
              <dl className="divide-y divide-[#EEF2F6] px-5 py-2 text-xs sm:text-[13px]">
                {author.bankDetails?.accountHolderName && (
                  <div className="flex items-center justify-between gap-3 py-3">
                    <dt className="text-[#64748B]">Account Holder</dt>
                    <dd className="font-semibold text-[#0F172A]">
                      {author.bankDetails.accountHolderName}
                    </dd>
                  </div>
                )}
                {author.bankDetails?.accountNumber && (
                  <div className="flex items-center justify-between gap-3 py-3">
                    <dt className="text-[#64748B]">Account Number</dt>
                    <dd className="font-mono font-semibold text-[#0F172A]">
                      {maskAccountNumber(author.bankDetails.accountNumber)}
                    </dd>
                  </div>
                )}
                {author.bankDetails?.ifscCode && (
                  <div className="flex items-center justify-between gap-3 py-3">
                    <dt className="text-[#64748B]">Bank &amp; IFSC</dt>
                    <dd className="text-right font-medium text-[#0F172A]">
                      {[author.bankDetails.bankName, author.bankDetails.ifscCode]
                        .filter(Boolean)
                        .join(' · ')}
                    </dd>
                  </div>
                )}
                {author.bankDetails?.upiId && (
                  <div className="flex items-center justify-between gap-3 py-3">
                    <dt className="text-[#64748B]">UPI ID</dt>
                    <dd className="font-mono font-medium text-[#0F172A]">
                      {author.bankDetails.upiId}
                    </dd>
                  </div>
                )}
              </dl>
            ) : (
              <div className="flex flex-col items-start justify-between gap-3 p-5 text-xs text-[#64748B]">
                <span>No payout account added yet.</span>
                {canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      resetDraftFromAuthor();
                      setEditTab('bank');
                      setMode('edit');
                    }}
                  >
                    Add Bank Details
                  </Button>
                )}
              </div>
            )}
          </section>

          <section className={cn(cardClass, 'lg:col-span-2')}>
            <div className="flex items-center gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
              <Globe className="size-4 text-[#0A2A66]" />
              <h2 className="text-sm font-semibold text-[#0F172A]">Author Bio &amp; Links</h2>
            </div>
            <div className="space-y-4 p-5">
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#334155]">
                {author.bio?.trim() || 'No author bio added yet.'}
              </p>

              {socialItems.length > 0 && (
                <div className="flex flex-wrap gap-2 border-t border-[#EEF2F6] pt-3">
                  {socialItems.map((s) => (
                    <a
                      key={s.label}
                      href={s.url!.startsWith('http') ? s.url : `https://${s.url}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE4EF] bg-[#FAFBFD] px-3 py-1.5 text-xs font-semibold text-[#0A2A66] hover:border-[#0A2A66] hover:bg-[#EEF3FB]"
                    >
                      <span>{s.label}</span>
                      <ExternalLink className="size-3" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      ) : (
        /* ================================================================= */
        /* EDIT MODE: 3 FILLED-PILL TABS (Personal | Public Bio | Bank)      */
        /* ================================================================= */
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div
            role="tablist"
            aria-label="Edit profile sections"
            className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[#DCE4EF] bg-[#F1F5F9] p-1.5"
          >
            {(
              [
                { id: 'personal', label: '1. Personal & Address' },
                { id: 'bio', label: '2. Public Bio & Links' },
                { id: 'bank', label: '3. Bank & Payout' },
              ] as const
            ).map((t) => {
              const active = editTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setEditTab(t.id)}
                  className={cn(
                    'min-h-10 flex-1 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer sm:text-sm',
                    active
                      ? 'bg-[#0A2A66] text-white shadow-xs'
                      : 'text-[#334155] hover:bg-white',
                  )}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          <section className={cn(cardClass, 'p-5 space-y-4')}>
            {editTab === 'personal' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3 pb-1">
                  <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 text-xs font-semibold text-[#0A2A66] hover:bg-[#EEF3FB]">
                    <Camera className="size-3.5" />
                    <span>{photo ? 'Change Photo' : 'Upload Photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => void handlePhotoUpload(e)}
                    />
                  </label>
                  {photo && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setPhoto(null)}
                    >
                      Remove Photo
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <Input
                    label="Full Name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <Input
                    label="Pen Name (Optional)"
                    value={penName}
                    onChange={(e) => setPenName(e.target.value)}
                  />
                  <Input
                    label="Mobile Number"
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                  />
                  <Input
                    label="WhatsApp Number"
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                  />
                  <div className="sm:col-span-2">
                    <Input
                      label="Street Address"
                      value={addressLine}
                      onChange={(e) => setAddressLine(e.target.value)}
                    />
                  </div>
                  <Input label="City" value={city} onChange={(e) => setCity(e.target.value)} />
                  <Input
                    label="District"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                  />
                  <Input
                    label="State"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                  />
                  <Input
                    label="PIN Code"
                    value={pinCode}
                    onChange={(e) => setPinCode(e.target.value)}
                  />
                  <Input
                    label="PAN (Optional)"
                    placeholder="ABCDE1234F"
                    value={panNumber}
                    onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                  />
                </div>
              </div>
            )}

            {editTab === 'bio' && (
              <div className="space-y-4">
                <Input
                  label="Headline / Profession (Optional)"
                  placeholder="e.g. Poet & Educator"
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                />
                <label className="block space-y-1.5 text-xs font-semibold text-[#334155]">
                  <span>Author Bio</span>
                  <textarea
                    rows={5}
                    maxLength={2000}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Short biography for readers and your author page…"
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-sm font-normal leading-relaxed text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <Input
                    label="Website"
                    placeholder="https://..."
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                  />
                  <Input
                    label="Instagram"
                    placeholder="https://instagram.com/..."
                    value={instagram}
                    onChange={(e) => setInstagram(e.target.value)}
                  />
                  <Input
                    label="Goodreads"
                    placeholder="https://goodreads.com/..."
                    value={goodreads}
                    onChange={(e) => setGoodreads(e.target.value)}
                  />
                  <Input
                    label="LinkedIn"
                    placeholder="https://linkedin.com/in/..."
                    value={linkedin}
                    onChange={(e) => setLinkedin(e.target.value)}
                  />
                </div>
              </div>
            )}

            {editTab === 'bank' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <Input
                    label="Account Holder Name"
                    value={accountHolderName}
                    onChange={(e) => setAccountHolderName(e.target.value)}
                  />
                  <Input
                    label="Account Number"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value.replace(/\s+/g, ''))}
                  />
                  <Input
                    label={ifscLookingUp ? 'IFSC Code (Looking up…)' : 'IFSC Code'}
                    placeholder="HDFC0001234"
                    value={ifscCode}
                    onChange={(e) => void handleIfscChange(e.target.value)}
                  />
                  <Input
                    label="Bank Name"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                  />
                  <Input
                    label="Branch"
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                  />
                  <Input
                    label="UPI ID (Optional)"
                    placeholder="name@bank"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                  />
                </div>

                {bankStatus === 'verified' && (
                  <p className="text-xs text-[#64748B]">
                    Editing verified bank account details sends the account for re-verification before the next payout.
                  </p>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-[#EEF2F6] pt-4">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  resetDraftFromAuthor();
                  setMode('view');
                }}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={saving}>
                Save Changes
              </Button>
            </div>
          </section>
        </form>
      )}
    </div>
  );
}
