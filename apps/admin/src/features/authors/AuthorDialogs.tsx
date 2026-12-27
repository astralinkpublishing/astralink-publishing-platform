import { useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  FileSignature,
  FileText,
  Landmark,
  Package,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AUTHOR_PUBLISHING_PLANS,
  BOOK_GENRE_CATEGORIES,
  addLead,
  upsertAuthorProfile,
} from './crmModel';
import type {
  Author,
  AuthorBankDetails,
  CrmState,
  PayoutMethodType,
} from './crmModel';
import { evaluatePublicProfileReadiness } from './authorProfileModel';
import {
  INDIA_STATES,
  composeStructuredAddress,
  getDistrictsForState,
  parseLegacyAddress,
} from '../../../../main/src/lib/indiaLocations';
import { agreementStates } from '../agreements/agreementModel';
import { fileKinds, formats, projectStatus } from '../projects/projectModel';
import { money } from '../../domain/workspace';
import type { ScopedAuthorWorkspaceData } from './authorScope';
import { Button, Dialog, Input, Select, Status } from '@/design-system';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

function compressAuthorPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid PNG or JPG image file.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxDim = 640;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas compression unavailable in this browser.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        let quality = 0.78;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 105000 && quality > 0.35) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        if (dataUrl.length > 118000) {
          reject(new Error('Compressed photo is still too large. Please pick a simpler portrait image.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const dialogSelectClass =
  'w-full min-h-[40px] rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)] disabled:bg-[var(--ds-surface-subtle)] disabled:text-[var(--ds-text-muted)]';

export function AuthorProfileDialog({
  open,
  onOpenChange,
  editingAuthor,
  state,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingAuthor: Author | null;
  state: CrmState;
  onSave: (nextState: CrmState, savedAuthor: Author, emailChanged: boolean) => void | Promise<void>;
}) {
  const initialAddr =
    editingAuthor &&
    (editingAuthor.addressLine ||
      editingAuthor.state ||
      editingAuthor.district ||
      editingAuthor.city ||
      editingAuthor.pinCode)
      ? {
          addressLine: editingAuthor.addressLine ?? '',
          city: editingAuthor.city ?? '',
          district: editingAuthor.district ?? '',
          state: editingAuthor.state ?? '',
          pinCode: editingAuthor.pinCode ?? '',
        }
      : parseLegacyAddress(editingAuthor?.address, editingAuthor?.location);

  const [openBasic, setOpenBasic] = useState(true);
  const [openAddress, setOpenAddress] = useState(Boolean(initialAddr.state || initialAddr.addressLine));
  const [openBank, setOpenBank] = useState(Boolean(editingAuthor?.bankDetails || editingAuthor?.panNumber));
  const [openPublic, setOpenPublic] = useState(Boolean(editingAuthor?.bio || editingAuthor?.role));

  const [name, setName] = useState(editingAuthor?.name ?? '');
  const [penName, setPenName] = useState(editingAuthor?.penName ?? '');
  const [title, setTitle] = useState(editingAuthor?.title ?? '');
  const [plan, setPlan] = useState(editingAuthor?.plan ?? 'Infinity');
  const [portalEmail, setPortalEmail] = useState(editingAuthor?.portalEmail ?? '');
  const [mobileNumber, setMobileNumber] = useState(editingAuthor?.mobileNumber ?? '');
  const [whatsappNumber, setWhatsappNumber] = useState(editingAuthor?.whatsappNumber ?? '');
  const [photo, setPhoto] = useState(editingAuthor?.photo ?? '');
  const [compressing, setCompressing] = useState(false);

  const [addressLine, setAddressLine] = useState(initialAddr.addressLine);
  const [stateName, setStateName] = useState(initialAddr.state);
  const [district, setDistrict] = useState(initialAddr.district);
  const [city, setCity] = useState(initialAddr.city);
  const [pinCode, setPinCode] = useState(initialAddr.pinCode);

  const existingBank: AuthorBankDetails = editingAuthor?.bankDetails ?? {};
  const [payoutMethod, setPayoutMethod] = useState<PayoutMethodType>(existingBank.payoutMethod ?? 'bank');
  const [accountHolderName, setAccountHolderName] = useState(existingBank.accountHolderName ?? '');
  const [bankName, setBankName] = useState(existingBank.bankName ?? '');
  const [accountNumber, setAccountNumber] = useState(existingBank.accountNumber ?? '');
  const [ifscCode, setIfscCode] = useState(existingBank.ifscCode ?? '');
  const [branchName, setBranchName] = useState(existingBank.branchName ?? '');
  const [accountType, setAccountType] = useState<'Savings' | 'Current'>(existingBank.accountType ?? 'Savings');
  const [upiId, setUpiId] = useState(existingBank.upiId ?? '');
  const [upiVerified, setUpiVerified] = useState(Boolean(existingBank.upiVerified));
  const [panNumber, setPanNumber] = useState(editingAuthor?.panNumber ?? '');

  const [role, setRole] = useState(editingAuthor?.role ?? '');
  const [category, setCategory] = useState(editingAuthor?.category ?? 'Fiction');
  const [featuredBookTitle, setFeaturedBookTitle] = useState(editingAuthor?.featuredBookTitle ?? '');
  const [bio, setBio] = useState(editingAuthor?.bio ?? '');
  const [testimonial, setTestimonial] = useState(editingAuthor?.testimonial ?? '');
  const [website, setWebsite] = useState(editingAuthor?.socialLinks?.website ?? '');
  const [instagram, setInstagram] = useState(editingAuthor?.socialLinks?.instagram ?? '');
  const [linkedin, setLinkedin] = useState(editingAuthor?.socialLinks?.linkedin ?? '');
  const [goodreads, setGoodreads] = useState(editingAuthor?.socialLinks?.goodreads ?? '');
  const [showOnOurAuthors, setShowOnOurAuthors] = useState(Boolean(editingAuthor?.showOnOurAuthors));
  const [displayOrder, setDisplayOrder] = useState(
    String(editingAuthor?.displayOrder ?? state.authors.length + 1),
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const photoInputRef = useRef<HTMLInputElement>(null);

  const stateDistricts = getDistrictsForState(stateName);
  const publicReadiness = evaluatePublicProfileReadiness({ name, photo, bio });

  async function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setCompressing(true);
    try {
      const compressed = await compressAuthorPhoto(file);
      setPhoto(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process photo.');
    } finally {
      setCompressing(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const effectiveShowPublic = showOnOurAuthors && publicReadiness.ready;
      if (showOnOurAuthors && !publicReadiness.ready) {
        throw new Error(
          `Add ${publicReadiness.missing.join(', ')} before enabling Show on Our Authors.`,
        );
      }
      const composed = composeStructuredAddress({
        addressLine,
        city,
        district,
        state: stateName,
        pinCode,
      });
      const prevEmail = (editingAuthor?.portalEmail ?? '').toLowerCase();
      const { state: nextState, author } = upsertAuthorProfile(state, {
        id: editingAuthor?.id,
        name,
        title,
        penName,
        plan,
        portalEmail,
        mobileNumber,
        whatsappNumber,
        addressLine,
        city,
        district,
        state: stateName,
        pinCode,
        address: composed.address,
        location: composed.location,
        panNumber,
        socialLinks: {
          website,
          instagram,
          linkedin,
          goodreads,
        },
        photo,
        role,
        category,
        featuredBookTitle,
        bio,
        testimonial,
        showOnOurAuthors: effectiveShowPublic,
        displayOrder: Number(displayOrder) || undefined,
        bankDetails: {
          payoutMethod,
          accountHolderName,
          bankName,
          accountNumber,
          ifscCode,
          branchName,
          accountType,
          upiId,
          upiVerified,
        },
      });
      const emailChanged = (author.portalEmail ?? '').toLowerCase() !== prevEmail;
      await onSave(nextState, author, emailChanged);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save author profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      maxWidth="lg"
      title={editingAuthor ? `Edit ${editingAuthor.name}` : 'Add Author Profile'}
      description="Only author full name is required. All contact, address, bank, tax, and public profile fields are optional for Admin."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={saving} form="author-profile-dialog-form">
            {editingAuthor ? 'Save changes' : 'Create author'}
          </Button>
        </>
      }
    >
      <form
        id="author-profile-dialog-form"
        onSubmit={handleSubmit}
        className="max-h-[65vh] space-y-3 overflow-y-auto pr-1"
      >
        <div className="overflow-hidden rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 bg-[var(--ds-surface-subtle)] px-4 py-3 text-left text-[13px] font-semibold text-[var(--ds-text)]"
            aria-expanded={openBasic}
            onClick={() => setOpenBasic((v) => !v)}
          >
            <span>1. Identity, Contact &amp; Photograph</span>
            {openBasic ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </button>
          {openBasic && (
            <div className="grid grid-cols-1 gap-3.5 border-t border-[var(--ds-border-subtle)] p-4 sm:grid-cols-2">
              <Input
                label="Author full name"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Aarav Sharma"
              />
              <Input
                label="Pen name (optional)"
                maxLength={100}
                value={penName}
                onChange={(e) => setPenName(e.target.value)}
                placeholder="Optional literary pen name"
              />
              <Input
                label="Primary book title (optional)"
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Optional book title"
              />
              <Select
                label="Publishing plan"
                value={plan}
                onValueChange={setPlan}
                options={AUTHOR_PUBLISHING_PLANS.map((p) => ({ value: p, label: p }))}
              />
              <Input
                label="Author Portal Google Email (optional)"
                type="email"
                maxLength={254}
                value={portalEmail}
                onChange={(e) => setPortalEmail(e.target.value)}
                placeholder="author@gmail.com"
                hint="Used to authorize the author's verified Google sign-in."
                wrapperClassName="sm:col-span-2"
              />
              <Input
                label="Mobile number (optional)"
                type="tel"
                maxLength={30}
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value)}
                placeholder="+91 98765 43210"
              />
              <Input
                label="WhatsApp number (optional)"
                type="tel"
                maxLength={30}
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="Leave blank if same as mobile"
              />
              <div className="sm:col-span-2 flex flex-wrap items-center gap-4 rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3">
                <div className="author-avatar-preview">
                  {photo ? (
                    <img src={photo} alt="Author portrait preview" />
                  ) : (
                    <span>{(name.trim()[0] || 'A').toUpperCase()}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="text-[12px] font-semibold text-[var(--ds-text)]">
                    Author portrait (auto-compressed ≤ 640px JPEG)
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      hidden
                      onChange={(e) => void handlePhotoUpload(e)}
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={compressing}
                      leadingIcon={<Upload className="size-3.5" />}
                      onClick={() => photoInputRef.current?.click()}
                    >
                      {photo ? 'Replace photo' : 'Upload photo'}
                    </Button>
                    {photo && (
                      <Button
                        size="sm"
                        variant="ghost"
                        leadingIcon={<Trash2 className="size-3.5" />}
                        onClick={() => setPhoto('')}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="overflow-hidden rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 bg-[var(--ds-surface-subtle)] px-4 py-3 text-left text-[13px] font-semibold text-[var(--ds-text)]"
            aria-expanded={openAddress}
            onClick={() => setOpenAddress((v) => !v)}
          >
            <span>2. Structured Address (State &amp; District · Optional)</span>
            {openAddress ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </button>
          {openAddress && (
            <div className="grid grid-cols-1 gap-3.5 border-t border-[var(--ds-border-subtle)] p-4 sm:grid-cols-2">
              <Input
                label="House / street address & locality"
                maxLength={240}
                value={addressLine}
                onChange={(e) => setAddressLine(e.target.value)}
                placeholder="House/Flat No., Street, Locality"
                wrapperClassName="sm:col-span-2"
              />
              <label className="block space-y-1">
                <span className="text-[12px] font-semibold text-[var(--ds-slate)]">
                  State / Union Territory
                </span>
                <select
                  aria-label="State or Union Territory"
                  className={dialogSelectClass}
                  value={stateName}
                  onChange={(e) => {
                    setStateName(e.target.value);
                    setDistrict('');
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
              <label className="block space-y-1">
                <span className="text-[12px] font-semibold text-[var(--ds-slate)]">District</span>
                <select
                  aria-label="District"
                  className={dialogSelectClass}
                  disabled={!stateName}
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                >
                  <option value="">{stateName ? 'Select district' : 'Select state first'}</option>
                  {stateDistricts.map((dist) => (
                    <option key={dist} value={dist}>
                      {dist}
                    </option>
                  ))}
                </select>
              </label>
              <Input
                label="City / Town"
                maxLength={80}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Optional city or town"
              />
              <Input
                label="PIN code"
                inputMode="numeric"
                maxLength={6}
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit PIN"
              />
            </div>
          )}
        </div>

        <div className="overflow-hidden rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 bg-[var(--ds-surface-subtle)] px-4 py-3 text-left text-[13px] font-semibold text-[var(--ds-text)]"
            aria-expanded={openBank}
            onClick={() => setOpenBank((v) => !v)}
          >
            <span className="inline-flex items-center gap-2">
              <Landmark className="size-4 text-[var(--ds-slate)]" aria-hidden="true" />
              3. Royalty Bank, UPI &amp; PAN Details (Optional)
            </span>
            {openBank ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </button>
          {openBank && (
            <div className="grid grid-cols-1 gap-3.5 border-t border-[var(--ds-border-subtle)] p-4 sm:grid-cols-2">
              <Select
                label="Preferred payout method"
                value={payoutMethod}
                onValueChange={(v) => setPayoutMethod(v as PayoutMethodType)}
                options={[
                  { value: 'bank', label: 'Bank Transfer (NEFT / IMPS)' },
                  { value: 'upi', label: 'UPI Direct' },
                  { value: 'both', label: 'Both Bank & UPI' },
                ]}
              />
              <Select
                label="Account type"
                value={accountType}
                onValueChange={(v) => setAccountType(v as 'Savings' | 'Current')}
                options={[
                  { value: 'Savings', label: 'Savings' },
                  { value: 'Current', label: 'Current' },
                ]}
              />
              <Input
                label="Account holder name"
                maxLength={120}
                value={accountHolderName}
                onChange={(e) => setAccountHolderName(e.target.value)}
                placeholder="As per bank records"
              />
              <Input
                label="Bank name"
                maxLength={120}
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. HDFC Bank / SBI"
              />
              <Input
                label="Account number"
                maxLength={40}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="Bank account number"
              />
              <Input
                label="IFSC code"
                maxLength={20}
                value={ifscCode}
                onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                placeholder="e.g. HDFC0001234"
              />
              <Input
                label="Branch name"
                maxLength={120}
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="Branch city / area"
              />
              <Input
                label="UPI ID"
                maxLength={120}
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="name@okhdfcbank"
              />
              <Input
                label="PAN number (optional)"
                maxLength={10}
                value={panNumber}
                onChange={(e) =>
                  setPanNumber(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))
                }
                placeholder="e.g. ABCDE1234F"
                wrapperClassName="sm:col-span-2"
              />
              <label className="sm:col-span-2 flex items-center gap-2 text-[12px] font-medium text-[var(--ds-slate)]">
                <input
                  type="checkbox"
                  checked={upiVerified}
                  onChange={(e) => setUpiVerified(e.target.checked)}
                  disabled={!upiId.trim()}
                />
                Mark UPI ID as verified for royalty payouts
              </label>
            </div>
          )}
        </div>

        <div className="overflow-hidden rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 bg-[var(--ds-surface-subtle)] px-4 py-3 text-left text-[13px] font-semibold text-[var(--ds-text)]"
            aria-expanded={openPublic}
            onClick={() => setOpenPublic((v) => !v)}
          >
            <span>4. Public Bio, Links &amp; Our Authors Listing (Optional)</span>
            {openPublic ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </button>
          {openPublic && (
            <div className="grid grid-cols-1 gap-3.5 border-t border-[var(--ds-border-subtle)] p-4 sm:grid-cols-2">
              <Input
                label="Role / literary title"
                maxLength={100}
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="e.g. Debut Novelist / Poet"
              />
              <Select
                label="Genre category"
                value={category}
                onValueChange={setCategory}
                options={BOOK_GENRE_CATEGORIES.map((c) => ({ value: c, label: c }))}
              />
              <Input
                label="Display order position"
                type="number"
                min={1}
                max={9999}
                value={displayOrder}
                onChange={(e) => setDisplayOrder(e.target.value)}
              />
              <Input
                label="Featured book title (optional)"
                maxLength={160}
                value={featuredBookTitle}
                onChange={(e) => setFeaturedBookTitle(e.target.value)}
                placeholder="Leave blank to use primary title"
              />
              <label className="sm:col-span-2 flex flex-col gap-1.5 text-[12px] font-semibold text-[var(--ds-slate)]">
                Author biography
                <textarea
                  rows={3}
                  maxLength={4000}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Short author bio for back cover & Our Authors directory"
                  className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] font-normal text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
                />
              </label>
              <Input
                label="Website"
                type="url"
                maxLength={240}
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://yourwebsite.com"
              />
              <Input
                label="Instagram"
                type="url"
                maxLength={240}
                value={instagram}
                onChange={(e) => setInstagram(e.target.value)}
                placeholder="https://instagram.com/handle"
              />
              <Input
                label="LinkedIn"
                type="url"
                maxLength={240}
                value={linkedin}
                onChange={(e) => setLinkedin(e.target.value)}
                placeholder="https://linkedin.com/in/profile"
              />
              <Input
                label="Goodreads"
                type="url"
                maxLength={240}
                value={goodreads}
                onChange={(e) => setGoodreads(e.target.value)}
                placeholder="https://goodreads.com/author/..."
              />
              <label className="sm:col-span-2 flex flex-col gap-1.5 text-[12px] font-semibold text-[var(--ds-slate)]">
                Author testimonial
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={testimonial}
                  onChange={(e) => setTestimonial(e.target.value)}
                  placeholder="Quote about publishing experience with Astralink"
                  className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] font-normal text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
                />
              </label>
              <div className="sm:col-span-2 space-y-1 rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3">
                <label className="flex items-center gap-2 text-[12px] font-semibold text-[var(--ds-text)]">
                  <input
                    type="checkbox"
                    checked={showOnOurAuthors && publicReadiness.ready}
                    disabled={!publicReadiness.ready}
                    onChange={(e) => setShowOnOurAuthors(e.target.checked)}
                  />
                  Show this author on Main Website · Our Authors
                </label>
                {!publicReadiness.ready && (
                  <p className="text-[11px] text-[var(--ds-text-muted)]">
                    Locked until required public fields are added: {publicReadiness.missing.join(', ')}.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {error && (
          <p className="text-[12px] font-medium text-[var(--ds-danger-text)]" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

export function NewEnquiryDialog({
  open,
  onOpenChange,
  state,
  onCreated,
  onCreateBackendLead,
  defaultCoordinator,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: CrmState;
  onCreated: (next: CrmState, leadId: string) => void | Promise<void>;
  onCreateBackendLead?: (input: {
    name: string;
    email?: string;
    phone?: string;
    bookTitle: string;
    followUpDate?: string | null;
    internalNotes?: string;
    assignedCoordinatorName?: string;
  }) => Promise<string>;
  defaultCoordinator?: string;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (onCreateBackendLead) {
      setSubmitting(true);
      try {
        const createdId = await onCreateBackendLead({
          name: name.trim(),
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
          bookTitle: title.trim(),
          followUpDate: date || null,
          internalNotes: note.trim() || undefined,
          assignedCoordinatorName: defaultCoordinator,
        });
        setName('');
        setEmail('');
        setPhone('');
        setTitle('');
        setDate('');
        setNote('');
        await onCreated(state, createdId);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to create enquiry.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    try {
      setSubmitting(true);
      const next = addLead(state, { name, title, followUp: date, note }, new Date().toISOString());
      const createdId = next.leads[next.leads.length - 1].id;
      await onCreated(next, createdId);
      setName('');
      setEmail('');
      setPhone('');
      setTitle('');
      setDate('');
      setNote('');

    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create enquiry.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      maxWidth="sm"
      title="New author enquiry"
      description="Capture an inbound publishing enquiry with an optional follow-up date."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="new-enquiry-dialog-form" disabled={submitting}>
            {submitting ? 'Creating…' : 'Create enquiry'}
          </Button>
        </>
      }
    >
      <form id="new-enquiry-dialog-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        <Input
          label="Author name"
          required
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Author full name"
        />
        {onCreateBackendLead && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Email"
              type="email"
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="author@example.com"
            />
            <Input
              label="Phone"
              maxLength={30}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91"
            />
          </div>
        )}
        <Input
          label="Working book title"
          required
          maxLength={160}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Manuscript or book title"
        />
        <Input
          label="Follow-up date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[var(--ds-slate)]">
          Note
          <textarea
            rows={3}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Initial context or package interest"
            className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] font-normal text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
          />
        </label>
        {error && (
          <p className="text-[12px] font-medium text-[var(--ds-danger-text)]" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

export function ProjectQuickInspector({
  open,
  onOpenChange,
  author,
  scoped,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  author: Author;
  scoped: ScopedAuthorWorkspaceData;
}) {
  const project = scoped.activeProject;
  const latestAgreement = scoped.projectAgreements.at(-1);
  const totalProjectRoyalty = scoped.projectRoyalties.reduce((sum, r) => sum + r.amount, 0);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full max-w-[440px] border-l border-[var(--ds-border)] bg-[var(--ds-surface)] p-0 sm:max-w-[440px]"
      >
        <SheetHeader className="border-b border-[var(--ds-border-subtle)] px-5 py-4">
          <SheetTitle className="text-[16px] font-bold text-[var(--ds-text)]">
            {project ? project.title : 'Project quick inspector'}
          </SheetTitle>
          <SheetDescription className="text-[12px] text-[var(--ds-text-muted)]">
            {project
              ? `${project.id} · Scoped strictly to this book under ${author.name}`
              : `No active project selected for ${author.name}.`}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-[13px]">
          {!project ? (
            <p className="text-[var(--ds-slate)]">
              Create a publishing project for this author to inspect files, agreements, proofs, and distribution here.
            </p>
          ) : (
            <>
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                  Project summary
                </div>
                <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--ds-slate)]">Stage</span>
                    <Status tone="info" label={projectStatus(project)} />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--ds-slate)]">Package</span>
                    <strong className="text-[var(--ds-text)]">{project.plan.name}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--ds-slate)]">Editions</span>
                    <span className="text-[var(--ds-text)]">
                      {project.editions.length
                        ? project.editions.map((e) => formats[e.format]).join(', ')
                        : 'None recorded'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                    <FileSignature className="size-3.5" aria-hidden="true" /> Agreement
                  </span>
                  <a
                    href={`#/agreements/${encodeURIComponent(project.id)}`}
                    className="text-link"
                    onClick={() => onOpenChange(false)}
                  >
                    Open <ArrowUpRight className="size-3.5" />
                  </a>
                </div>
                {latestAgreement ? (
                  <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-[var(--ds-text)]">{latestAgreement.snapshot.title}</strong>
                      <Status
                        tone={latestAgreement.status === 'signed_and_executed' ? 'success' : 'warning'}
                        label={agreementStates[latestAgreement.status]}
                      />
                    </div>
                    {latestAgreement.execution?.certificateHash && (
                      <p className="text-[11px] font-mono text-[var(--ds-text-muted)]">
                        Cert: {latestAgreement.execution.certificateHash}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-[12px] text-[var(--ds-text-muted)]">No agreement recorded for this project.</p>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                    <FileText className="size-3.5" aria-hidden="true" /> Files &amp; Current Proofs
                  </span>
                  <a
                    href={`#/projects/${encodeURIComponent(project.id)}/proofs`}
                    className="text-link"
                    onClick={() => onOpenChange(false)}
                  >
                    Open <ArrowUpRight className="size-3.5" />
                  </a>
                </div>
                <p className="text-[12px] text-[var(--ds-slate)] tabular-nums">
                  {scoped.projectFiles.length} registered version(s) · {scoped.projectApprovals.length} current proof(s)
                </p>
                {scoped.projectApprovals.length > 0 && (
                  <ul className="m-0 list-none space-y-1.5 p-0">
                    {scoped.projectApprovals.map(({ proof, version }) => (
                      <li
                        key={proof.versionId}
                        className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] px-3 py-2 text-[12px]"
                      >
                        <span className="truncate text-[var(--ds-text)]">
                          {fileKinds[version.kind]} v{version.number} · {version.name}
                        </span>
                        <Status
                          tone={
                            proof.state === 'approved_demo'
                              ? 'success'
                              : proof.state === 'changes_requested'
                                ? 'danger'
                                : 'warning'
                          }
                          label={
                            proof.state === 'approved_demo'
                              ? 'Approved'
                              : proof.state === 'changes_requested'
                                ? 'Revisions'
                                : 'Pending'
                          }
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                    <Package className="size-3.5" aria-hidden="true" /> Print, Copies &amp; Royalties
                  </span>
                  <a
                    href={`#/books/${encodeURIComponent(project.bookId)}`}
                    className="text-link"
                    onClick={() => onOpenChange(false)}
                  >
                    Books <ArrowUpRight className="size-3.5" />
                  </a>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-2.5">
                    <div className="text-[15px] font-bold tabular-nums text-[var(--ds-text)]">
                      {scoped.projectRuns.length}
                    </div>
                    <div className="text-[11px] text-[var(--ds-text-muted)]">Print runs</div>
                  </div>
                  <div className="rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-2.5">
                    <div className="text-[15px] font-bold tabular-nums text-[var(--ds-text)]">
                      {scoped.projectShipments.length}
                    </div>
                    <div className="text-[11px] text-[var(--ds-text-muted)]">Shipments</div>
                  </div>
                  <div className="rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-2.5">
                    <div className="text-[15px] font-bold tabular-nums text-[var(--ds-text)]">
                      {money(totalProjectRoyalty)}
                    </div>
                    <div className="text-[11px] text-[var(--ds-text-muted)]">Royalties</div>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex flex-wrap gap-2">
                <a
                  href={`#/projects/${encodeURIComponent(project.id)}/overview`}
                  className="primary-button"
                  onClick={() => onOpenChange(false)}
                >
                  Open full project <ArrowUpRight className="size-4" />
                </a>
                <a
                  href={`#/portal/${encodeURIComponent(author.id)}`}
                  className="secondary-button"
                  onClick={() => onOpenChange(false)}
                >
                  <ShieldCheck className="size-4" /> Preview Author Portal
                </a>
              </div>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
