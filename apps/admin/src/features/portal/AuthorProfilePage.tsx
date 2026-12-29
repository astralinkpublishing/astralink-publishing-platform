import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  EyeOff,
  FileCheck2,
  Globe,
  Landmark,
  MapPin,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import type { AgreementState } from '../agreements/agreementModel';
import type { Author } from '../authors/crmModel';
import {
  bankVerificationLabel,
  evaluateAuthorProfileBadges,
  hasBankDetailsChanged,
  hasBankDetailsProvided,
  isValidPanNumber,
  isValidPinCode,
  maskPanNumber,
  resolveBankVerificationStatus,
  validateProfilePhotoFile,
} from '../authors/authorProfileModel';
import type {
  AuthorPortalProfilePatch,
  AuthorProfileBadge,
} from '../authors/authorProfileModel';
import { VALID_IFSC_RE, lookupIfscDetails } from '../authors/ifscLookup';
import { publishingApiUrl } from '../../backend/publishingOperations';
import {
  INDIA_STATES,
  composeStructuredAddress,
  getDistrictsForState,
  parseLegacyAddress,
} from '../../../../main/src/lib/indiaLocations';
import { Button, Input, Status } from '@/design-system';
import type { StatusTone } from '@/design-system';

type Props = {
  author: Author;
  agreements: AgreementState;
  publishedBooksCount?: number;
  saving?: boolean;
  onSaveProfile: (patch: AuthorPortalProfilePatch) => Promise<{
    bankVerificationInvalidated: boolean;
  }>;
  onOpenAgreements?: () => void;
};

const OTHER_DISTRICT_VALUE = '__other__';
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;

const selectClass =
  'w-full min-h-[44px] appearance-none rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] pl-3.5 pr-9 py-2 text-base sm:text-[14px] text-[var(--ds-text)] transition-colors focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)] disabled:cursor-not-allowed disabled:bg-[var(--ds-surface-subtle)] disabled:text-[var(--ds-text-muted)]';

const cardClass =
  'group rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] transition-colors open:border-[var(--ds-border-strong)]';

const summaryClass =
  'flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 sm:px-5 [&::-webkit-details-marker]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-navy)] focus-visible:ring-inset rounded-[var(--radius-panel)]';

function bankStatusTone(
  status: 'not_provided' | 'pending_verification' | 'verified' | 'reverification_required',
): StatusTone {
  if (status === 'verified') return 'success';
  if (status === 'reverification_required') return 'danger';
  if (status === 'pending_verification') return 'warning';
  return 'neutral';
}

function badgeToneClasses(tone: AuthorProfileBadge['tone']): string {
  switch (tone) {
    case 'success':
      return 'border-[var(--ds-success-border)] bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]';
    case 'info':
      return 'border-[#C7D7F5] bg-[var(--ds-navy-tint)] text-[var(--ds-navy)]';
    case 'copper':
      return 'border-[#E6C5AE] bg-[#FDF5EF] text-[#9A4B1E]';
    case 'warning':
      return 'border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)] text-[var(--ds-warning-text)]';
    case 'danger':
      return 'border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] text-[var(--ds-danger-text)]';
    default:
      return 'border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[var(--ds-slate)]';
  }
}

function BadgeIcon({ badge }: { badge: AuthorProfileBadge }) {
  if (badge.id === 'publishing_status') {
    if (badge.label === 'Published Author') return <Award className="size-3.5 shrink-0" aria-hidden="true" />;
    if (badge.label === 'Contracted Author') return <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />;
    return <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />;
  }
  if (badge.id === 'bank_verification') {
    if (badge.tone === 'success') return <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />;
    if (badge.tone === 'danger') return <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />;
    if (badge.tone === 'warning') return <Clock className="size-3.5 shrink-0" aria-hidden="true" />;
    return <Landmark className="size-3.5 shrink-0" aria-hidden="true" />;
  }
  return <FileCheck2 className="size-3.5 shrink-0" aria-hidden="true" />;
}

function SectionBadge({ done, optional = false }: { done: boolean; optional?: boolean }) {
  if (done) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ds-success-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--ds-success-text)]">
        <Check className="size-3" aria-hidden="true" />
        Complete
      </span>
    );
  }
  return (
    <span className="text-[11px] font-medium text-[var(--ds-text-muted)]">
      {optional ? 'Optional' : 'Required'}
    </span>
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read photograph file.'));
    };
    reader.onerror = () => reject(new Error('Could not read photograph file.'));
    reader.readAsDataURL(file);
  });
}

function resolveInitialAddress(author: Author) {
  if (author.addressLine || author.state || author.district || author.city || author.pinCode) {
    return {
      addressLine: author.addressLine ?? '',
      city: author.city ?? '',
      district: author.district ?? '',
      state: author.state ?? '',
      pinCode: author.pinCode ?? '',
    };
  }
  return parseLegacyAddress(author.address, author.location);
}

function computeLiveProfileProgress(input: {
  name: string;
  email: string;
  mobileNumber: string;
  addressLine: string;
  stateName: string;
  district: string;
  pinCode: string;
  bankDetails: {
    accountHolderName: string;
    bankName: string;
    accountNumber: string;
    ifscCode: string;
    upiId: string;
  };
  bio: string;
  photoPreview: string | null;
}): {
  percent: number;
  identityDone: boolean;
  addressDone: boolean;
  bankDone: boolean;
  publicDone: boolean;
  nextHint: string | null;
} {
  const hasIdentity = Boolean(input.name.trim() && input.email.trim());
  const hasMobile = Boolean(input.mobileNumber.trim());
  const identityDone = hasIdentity && hasMobile;

  const hasAddressLine = Boolean(input.addressLine.trim());
  const hasStateDistrict = Boolean(input.stateName.trim() && input.district.trim());
  const hasPin = Boolean(input.pinCode.trim() && isValidPinCode(input.pinCode));
  const addressDone = hasAddressLine && hasStateDistrict;

  const bankDone = hasBankDetailsProvided(input.bankDetails);
  const hasBio = input.bio.trim().length >= 15;
  const hasPhoto = Boolean(input.photoPreview);
  const publicDone = hasBio || hasPhoto;

  let score = 0;
  if (hasIdentity) score += 15;
  if (hasMobile) score += 15;
  if (hasAddressLine) score += 10;
  if (hasStateDistrict) score += 10;
  if (hasPin) score += 5;
  if (bankDone) score += 25;
  if (hasBio) score += 12;
  if (hasPhoto) score += 8;

  const missing: string[] = [];
  if (!identityDone) missing.push('contact');
  if (!addressDone) missing.push('address');
  if (!bankDone) missing.push('bank details');
  if (!hasBio) missing.push('bio');
  if (!hasPhoto) missing.push('photo');

  return {
    percent: Math.min(100, score),
    identityDone,
    addressDone,
    bankDone,
    publicDone,
    nextHint: missing.length > 0 ? `Add ${missing.slice(0, 2).join(' & ')}` : null,
  };
}

export default function AuthorProfilePage({
  author,
  agreements,
  publishedBooksCount,
  saving = false,
  onSaveProfile,
}: Props) {
  const bankStatus = resolveBankVerificationStatus(author);
  const badges = useMemo(
    () => evaluateAuthorProfileBadges(author, agreements, publishedBooksCount),
    [author, agreements, publishedBooksCount],
  );

  const initialAddr = useMemo(() => resolveInitialAddress(author), [author]);

  const [name, setName] = useState(author.name ?? '');
  const [penName, setPenName] = useState(author.penName ?? '');
  const [email, setEmail] = useState(author.portalEmail ?? '');
  const [mobileNumber, setMobileNumber] = useState(author.mobileNumber ?? '');
  const [whatsappNumber, setWhatsappNumber] = useState(author.whatsappNumber ?? '');

  const [addressLine, setAddressLine] = useState(initialAddr.addressLine);
  const [stateName, setStateName] = useState(initialAddr.state);
  const [district, setDistrict] = useState(initialAddr.district);
  const [customDistrict, setCustomDistrict] = useState('');
  const [city, setCity] = useState(initialAddr.city);
  const [pinCode, setPinCode] = useState(initialAddr.pinCode);

  const [accountHolderName, setAccountHolderName] = useState(
    author.bankDetails?.accountHolderName ?? '',
  );
  const [bankName, setBankName] = useState(author.bankDetails?.bankName ?? '');
  const [accountNumber, setAccountNumber] = useState(author.bankDetails?.accountNumber ?? '');
  const [showAccountNumber, setShowAccountNumber] = useState(false);
  const [ifscCode, setIfscCode] = useState(author.bankDetails?.ifscCode ?? '');
  const [ifscLookupStatus, setIfscLookupStatus] = useState('');

  useEffect(() => {
    const code = ifscCode.trim().toUpperCase();
    if (!VALID_IFSC_RE.test(code)) {
      setIfscLookupStatus('');
      return;
    }
    let cancelled = false;
    setIfscLookupStatus('Detecting bank & branch…');
    void lookupIfscDetails(code, publishingApiUrl()).then((res) => {
      if (cancelled) return;
      if (res) {
        setBankName(res.bankName);
        if (res.branchName) setBranchName(res.branchName);
        setIfscLookupStatus(
          res.branchName ? `Auto-filled: ${res.bankName} (${res.branchName})` : `Auto-filled: ${res.bankName}`,
        );
      } else {
        setIfscLookupStatus('Valid IFSC format');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ifscCode]);
  const [branchName, setBranchName] = useState(author.bankDetails?.branchName ?? '');
  const [accountType, setAccountType] = useState<'Savings' | 'Current'>(
    author.bankDetails?.accountType === 'Current' ? 'Current' : 'Savings',
  );
  const [upiId, setUpiId] = useState(author.bankDetails?.upiId ?? '');
  const [panNumber, setPanNumber] = useState(author.panNumber ?? '');

  const [website, setWebsite] = useState(author.socialLinks?.website ?? '');
  const [instagram, setInstagram] = useState(author.socialLinks?.instagram ?? '');
  const [linkedin, setLinkedin] = useState(author.socialLinks?.linkedin ?? '');
  const [goodreads, setGoodreads] = useState(author.socialLinks?.goodreads ?? '');

  const [bio, setBio] = useState(author.bio ?? '');

  const [photoPreview, setPhotoPreview] = useState<string | null>(author.photo ?? null);
  const [photoDirty, setPhotoDirty] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const feedbackRef = useRef<HTMLDivElement | null>(null);

  const [localSaving, setLocalSaving] = useState(false);
  const draftEdited = useRef(false);
  const [formError, setFormError] = useState('');
  const [formNotice, setFormNotice] = useState('');

  const stateDistricts = useMemo(() => getDistrictsForState(stateName), [stateName]);
  const isCustomDistrict =
    Boolean(stateName) &&
    (district === OTHER_DISTRICT_VALUE ||
      (Boolean(district) && !stateDistricts.includes(district)));

  const effectiveDistrict =
    district === OTHER_DISTRICT_VALUE ? customDistrict.trim() : district.trim();

  const addressPreview = useMemo(
    () =>
      composeStructuredAddress({
        addressLine,
        city,
        district: effectiveDistrict,
        state: stateName,
        pinCode,
      }),
    [addressLine, city, effectiveDistrict, stateName, pinCode],
  );

  const progress = useMemo(
    () =>
      computeLiveProfileProgress({
        name,
        email,
        mobileNumber,
        addressLine,
        stateName,
        district: effectiveDistrict,
        pinCode,
        bankDetails: {
          accountHolderName,
          bankName,
          accountNumber,
          ifscCode,
          upiId,
        },
        bio,
        photoPreview,
      }),
    [
      name,
      email,
      mobileNumber,
      addressLine,
      stateName,
      effectiveDistrict,
      pinCode,
      accountHolderName,
      bankName,
      accountNumber,
      ifscCode,
      upiId,
      bio,
      photoPreview,
    ],
  );

  function resetDraftFromAuthor() {
    const addr = resolveInitialAddress(author);
    setName(author.name ?? '');
    setPenName(author.penName ?? '');
    setEmail(author.portalEmail ?? '');
    setMobileNumber(author.mobileNumber ?? '');
    setWhatsappNumber(author.whatsappNumber ?? '');
    setAddressLine(addr.addressLine);
    setStateName(addr.state);
    const knownDistricts = getDistrictsForState(addr.state);
    if (addr.district && addr.state && !knownDistricts.includes(addr.district)) {
      setDistrict(OTHER_DISTRICT_VALUE);
      setCustomDistrict(addr.district);
    } else {
      setDistrict(addr.district);
      setCustomDistrict('');
    }
    setCity(addr.city);
    setPinCode(addr.pinCode);
    setAccountHolderName(author.bankDetails?.accountHolderName ?? '');
    setBankName(author.bankDetails?.bankName ?? '');
    setAccountNumber(author.bankDetails?.accountNumber ?? '');
    setIfscCode(author.bankDetails?.ifscCode ?? '');
    setBranchName(author.bankDetails?.branchName ?? '');
    setAccountType(author.bankDetails?.accountType === 'Current' ? 'Current' : 'Savings');
    setUpiId(author.bankDetails?.upiId ?? '');
    setPanNumber(author.panNumber ?? '');
    setWebsite(author.socialLinks?.website ?? '');
    setInstagram(author.socialLinks?.instagram ?? '');
    setLinkedin(author.socialLinks?.linkedin ?? '');
    setGoodreads(author.socialLinks?.goodreads ?? '');
    setBio(author.bio ?? '');
    setPhotoPreview(author.photo ?? null);
    setPhotoDirty(false);
    setPhotoError('');
    setFormError('');
    draftEdited.current = false;
  }

  useEffect(() => {
    if (draftEdited.current) return;
    resetDraftFromAuthor();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    author,
    author.id,
    author.name,
    author.penName,
    author.portalEmail,
    author.mobileNumber,
    author.whatsappNumber,
    author.address,
    author.addressLine,
    author.city,
    author.district,
    author.state,
    author.pinCode,
    author.location,
    author.panNumber,
    author.socialLinks?.website,
    author.socialLinks?.instagram,
    author.socialLinks?.linkedin,
    author.socialLinks?.goodreads,
    author.bio,
    author.photo,
    author.bankDetails?.accountHolderName,
    author.bankDetails?.bankName,
    author.bankDetails?.accountNumber,
    author.bankDetails?.ifscCode,
    author.bankDetails?.branchName,
    author.bankDetails?.accountType,
    author.bankDetails?.upiId,
  ]);

  const pendingBankChanges = hasBankDetailsChanged(author.bankDetails, {
    accountHolderName,
    bankName,
    accountNumber,
    ifscCode,
    branchName,
    accountType,
    upiId,
  });

  const isDirty = useMemo(() => {
    const addr = resolveInitialAddress(author);
    return (
      photoDirty ||
      pendingBankChanges ||
      name.trim() !== (author.name ?? '').trim() ||
      penName.trim() !== (author.penName ?? '').trim() ||
      email.trim().toLowerCase() !== (author.portalEmail ?? '').trim().toLowerCase() ||
      mobileNumber.trim() !== (author.mobileNumber ?? '').trim() ||
      whatsappNumber.trim() !== (author.whatsappNumber ?? '').trim() ||
      addressLine.trim() !== addr.addressLine.trim() ||
      stateName.trim() !== addr.state.trim() ||
      effectiveDistrict !== addr.district.trim() ||
      city.trim() !== addr.city.trim() ||
      pinCode.trim() !== addr.pinCode.trim() ||
      panNumber.trim().toUpperCase() !== (author.panNumber ?? '').trim().toUpperCase() ||
      website.trim() !== (author.socialLinks?.website ?? '').trim() ||
      instagram.trim() !== (author.socialLinks?.instagram ?? '').trim() ||
      linkedin.trim() !== (author.socialLinks?.linkedin ?? '').trim() ||
      goodreads.trim() !== (author.socialLinks?.goodreads ?? '').trim() ||
      bio.trim() !== (author.bio ?? '').trim()
    );
  }, [
    author,
    photoDirty,
    pendingBankChanges,
    name,
    penName,
    email,
    mobileNumber,
    whatsappNumber,
    addressLine,
    stateName,
    effectiveDistrict,
    city,
    pinCode,
    panNumber,
    website,
    instagram,
    linkedin,
    goodreads,
    bio,
  ]);

  const pinError =
    pinCode.trim().length > 0 && !isValidPinCode(pinCode)
      ? 'Enter a valid 6-digit PIN code'
      : undefined;
  const ifscError =
    ifscCode.trim().length > 0 && !IFSC_RE.test(ifscCode.trim().toUpperCase())
      ? '11-character IFSC (e.g. SBIN0001234)'
      : undefined;
  const panError =
    panNumber.trim().length > 0 && !isValidPanNumber(panNumber)
      ? '10-character PAN (e.g. ABCDE1234F)'
      : undefined;

  function handleStateChange(nextState: string) {
    draftEdited.current = true;
    setStateName(nextState);
    setDistrict('');
    setCustomDistrict('');
  }

  function handleDistrictChange(nextDistrict: string) {
    draftEdited.current = true;
    setDistrict(nextDistrict);
    if (nextDistrict !== OTHER_DISTRICT_VALUE) {
      setCustomDistrict('');
    }
  }

  async function handlePhotoSelect(e: ChangeEvent<HTMLInputElement>) {
    setPhotoError('');
    const file = e.target.files?.[0];
    if (!file) return;
    const validation = validateProfilePhotoFile(file);
    if (!validation.ok) {
      setPhotoError(validation.error);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPhotoPreview(dataUrl);
      draftEdited.current = true;
      setPhotoDirty(true);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Unable to preview photograph.');
    }
  }

  function handleRemovePhoto() {
    draftEdited.current = true;
    setPhotoPreview(null);
    setPhotoDirty(true);
    setPhotoError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function submitPatch(patch: AuthorPortalProfilePatch, successMessage: string) {
    setFormError('');
    setFormNotice('');
    setLocalSaving(true);
    try {
      const result = await onSaveProfile(patch);
      if (patch.photo !== undefined) setPhotoDirty(false);
      draftEdited.current = false;
      setFormNotice(
        result.bankVerificationInvalidated
          ? `${successMessage} Updated bank details require verification before royalty settlement.`
          : successMessage,
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save profile changes.');
      feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } finally {
      setLocalSaving(false);
    }
  }

  async function handleSaveAll(e: FormEvent) {
    e.preventDefault();
    if (pinError) {
      setFormError(pinError);
      feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (ifscError) {
      setFormError(ifscError);
      feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (panError) {
      setFormError(panError);
      feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    const composed = composeStructuredAddress({
      addressLine,
      city,
      district: effectiveDistrict,
      state: stateName,
      pinCode,
    });
    await submitPatch(
      {
        name,
        penName,
        portalEmail: email,
        mobileNumber,
        whatsappNumber,
        addressLine,
        city,
        district: effectiveDistrict,
        state: stateName,
        pinCode,
        address: composed.address,
        location: composed.location,
        panNumber: panNumber.trim().toUpperCase(),
        socialLinks: {
          website,
          instagram,
          linkedin,
          goodreads,
        },
        bio,
        photo: photoPreview,
        bankDetails: {
          accountHolderName,
          bankName,
          accountNumber,
          ifscCode,
          branchName,
          accountType,
          upiId,
        },
      },
      'Profile saved.',
    );
  }

  const initials = (name || author.name || author.id)
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  const busy = saving || localSaving;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Page Title */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold tracking-[-0.025em] text-[var(--ds-text)] sm:text-[26px]">
          My Profile
        </h1>
        {author.id && (
          <span className="font-mono text-[12px] tabular-nums text-[var(--ds-text-muted)]">
            {author.id}
          </span>
        )}
      </div>

      {/* Unified Minimalist Hero Identity Card: Avatar + Name + Badges + Inline Progress */}
      <section
        aria-label="Author identity and completion"
        className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-start gap-4">
          {/* Avatar with Integrated Upload Overlay */}
          <div className="relative shrink-0">
            <div className="flex size-[68px] items-center justify-center overflow-hidden rounded-full border border-[var(--ds-border)] bg-[var(--ds-navy-tint)] text-[20px] font-bold text-[var(--ds-navy)] sm:size-[76px]">
              {photoPreview ? (
                <img
                  src={photoPreview}
                  alt="Profile photograph preview"
                  className="size-full object-cover"
                />
              ) : (
                <span aria-hidden="true">{initials || <User className="size-7" />}</span>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Upload profile photograph"
              onChange={(e) => void handlePhotoSelect(e)}
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label={photoPreview ? 'Replace photograph' : 'Upload photograph'}
              title={photoPreview ? 'Replace photograph' : 'Upload photograph'}
              className="absolute -bottom-0.5 -right-0.5 flex size-8 items-center justify-center rounded-full border-2 border-[var(--ds-surface)] bg-[var(--ds-navy)] text-white shadow-sm transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-navy)] focus-visible:ring-offset-2 motion-reduce:transition-none"
            >
              <Camera className="size-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Identity & Photo Actions */}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h2 className="truncate text-[18px] font-semibold tracking-[-0.015em] text-[var(--ds-text)] sm:text-[20px]">
                {name.trim() || author.name || 'Author'}
              </h2>
              {penName.trim() && (
                <span className="truncate text-[13px] text-[var(--ds-text-muted)]">
                  · {penName.trim()}
                </span>
              )}
            </div>

            <p className="truncate text-[13px] text-[var(--ds-text-muted)]">
              {email.trim() || author.portalEmail || 'Add your contact details below'}
              {addressPreview.location ? ` · ${addressPreview.location}` : ''}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-[12px] font-medium text-[var(--ds-navy)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-navy)] rounded"
              >
                {photoPreview ? 'Change photo' : 'Add photo'}
              </button>
              {photoPreview && (
                <button
                  type="button"
                  onClick={handleRemovePhoto}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--ds-text-muted)] hover:text-[var(--ds-danger-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-navy)] rounded"
                >
                  <Trash2 className="size-3" aria-hidden="true" />
                  Remove
                </button>
              )}
              {photoDirty && (
                <span className="text-[11px] font-medium text-[var(--ds-copper)]">
                  Unsaved photo
                </span>
              )}
            </div>
            {photoError && (
              <p className="text-[12px] font-medium text-[var(--ds-danger-text)]" role="alert">
                {photoError}
              </p>
            )}
          </div>
        </div>

        {/* Badges + Compact Inline Progress Bar (Side-by-side on sm+, clean stack on narrow mobile) */}
        <div className="flex flex-col gap-3 border-t border-[var(--ds-border-subtle)] pt-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div
            aria-label="Author status badges"
            data-testid="author-profile-badges"
            className="flex flex-wrap items-center gap-1.5"
          >
            {badges.map((badge) => (
              <span
                key={badge.id}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-[0.01em] sm:text-[12px] ${badgeToneClasses(badge.tone)}`}
              >
                <BadgeIcon badge={badge} />
                {badge.label}
              </span>
            ))}
          </div>

          <div
            data-testid="author-profile-progress"
            className="w-full shrink-0 space-y-1.5 sm:w-52"
          >
            <div className="flex items-baseline justify-between gap-2 text-[12px]">
              <span className="font-medium text-[var(--ds-text-muted)]">
                Profile complete
              </span>
              <span
                className={`font-semibold tabular-nums ${
                  progress.percent === 100 ? 'text-[var(--ds-success-text)]' : 'text-[var(--ds-navy)]'
                }`}
              >
                {progress.percent}%
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Author profile completion"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress.percent}
              className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ds-neutral-bg)]"
            >
              <div
                style={{ width: `${progress.percent}%` }}
                className={`h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none ${
                  progress.percent === 100
                    ? 'bg-[var(--ds-success-text)]'
                    : 'bg-[var(--ds-navy)]'
                }`}
              />
            </div>
            {progress.nextHint && (
              <p className="text-[11px] text-[var(--ds-text-muted)] sm:text-right">
                {progress.nextHint}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Feedback Banners */}
      <div ref={feedbackRef} className="space-y-2 empty:hidden">
        {formError && (
          <div
            role="alert"
            className="rounded-[var(--radius-control-lg)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-4 py-3 text-[13px] font-medium text-[var(--ds-danger-text)]"
          >
            {formError}
          </div>
        )}

        {formNotice && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-[var(--radius-control-lg)] border border-[var(--ds-success-border)] bg-[var(--ds-success-bg)] px-4 py-3 text-[13px] font-medium text-[var(--ds-success-text)]"
          >
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{formNotice}</span>
          </div>
        )}
      </div>

      {/* Main Form — 4 Clean Minimalist Sections */}
      <form
        onSubmit={(e) => void handleSaveAll(e)}
        onChangeCapture={() => {
          draftEdited.current = true;
          if (formNotice) setFormNotice('');
        }}
        onInvalidCapture={(e) => {
          if (e.target instanceof HTMLElement) {
            const panel = e.target.closest('details');
            if (panel) panel.open = true;
          }
        }}
        className="space-y-3.5"
      >
        {/* 1. Identity & Contact */}
        <details open className={cardClass}>
          <summary className={summaryClass}>
            <span className="inline-flex items-center gap-2.5 text-[15px] font-semibold text-[var(--ds-text)]">
              <User className="size-4 text-[var(--ds-navy)] shrink-0" aria-hidden="true" />
              Identity &amp; contact
            </span>
            <span className="inline-flex items-center gap-2.5">
              <SectionBadge done={progress.identityDone} />
              <ChevronDown
                className="size-4 text-[var(--ds-text-muted)] transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </span>
          </summary>

          <div className="grid grid-cols-1 gap-4 border-t border-[var(--ds-border-subtle)] px-4 pb-5 pt-4 sm:grid-cols-2 sm:px-5">
            <Input
              label="Full name"
              required
              maxLength={120}
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Input
              label="Pen name (optional)"
              maxLength={120}
              value={penName}
              onChange={(e) => setPenName(e.target.value)}
              placeholder="Name displayed on book cover"
            />
            <Input
              label="Email address"
              type="email"
              required
              autoComplete="email"
              maxLength={160}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Input
              label="Mobile number"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              maxLength={30}
              value={mobileNumber}
              onChange={(e) => setMobileNumber(e.target.value)}
              placeholder="+91 98XXX XXXXX"
            />
            <div className="sm:col-span-2 sm:max-w-[calc(50%-0.5rem)]">
              <Input
                label="WhatsApp number (optional)"
                type="tel"
                inputMode="tel"
                maxLength={30}
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="Same as mobile or separate WhatsApp"
              />
            </div>
          </div>
        </details>

        {/* 2. Structured Address (State -> District Dropdowns) */}
        <details open className={cardClass}>
          <summary className={summaryClass}>
            <span className="inline-flex items-center gap-2.5 text-[15px] font-semibold text-[var(--ds-text)]">
              <MapPin className="size-4 text-[var(--ds-navy)] shrink-0" aria-hidden="true" />
              Address
            </span>
            <span className="inline-flex items-center gap-2.5">
              <SectionBadge done={progress.addressDone} />
              <ChevronDown
                className="size-4 text-[var(--ds-text-muted)] transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </span>
          </summary>

          <div className="grid grid-cols-1 gap-4 border-t border-[var(--ds-border-subtle)] px-4 pb-5 pt-4 sm:grid-cols-2 sm:px-5">
            <div className="sm:col-span-2">
              <Input
                label="House / street address & locality"
                required
                autoComplete="street-address"
                maxLength={240}
                value={addressLine}
                onChange={(e) => setAddressLine(e.target.value)}
                placeholder="House/Flat No., Street, Colony or Locality"
              />
            </div>

            <label className="block space-y-1.5">
              <span className="block text-[13px] font-medium text-[var(--ds-text)]">
                State / Union Territory <span className="text-[var(--ds-danger-text)]">*</span>
              </span>
              <div className="relative">
                <select
                  required
                  aria-label="State or Union Territory"
                  value={stateName}
                  onChange={(e) => handleStateChange(e.target.value)}
                  className={selectClass}
                >
                  <option value="">Select state or UT</option>
                  {INDIA_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ds-text-muted)]"
                  aria-hidden="true"
                />
              </div>
            </label>

            <label className="block space-y-1.5">
              <span className="block text-[13px] font-medium text-[var(--ds-text)]">
                District <span className="text-[var(--ds-danger-text)]">*</span>
              </span>
              <div className="relative">
                <select
                  required
                  aria-label="District"
                  disabled={!stateName}
                  value={isCustomDistrict ? OTHER_DISTRICT_VALUE : district}
                  onChange={(e) => handleDistrictChange(e.target.value)}
                  className={selectClass}
                >
                  <option value="">
                    {stateName ? 'Select district' : 'Select state first'}
                  </option>
                  {stateDistricts.map((dist) => (
                    <option key={dist} value={dist}>
                      {dist}
                    </option>
                  ))}
                  {stateName && <option value={OTHER_DISTRICT_VALUE}>Other district</option>}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ds-text-muted)]"
                  aria-hidden="true"
                />
              </div>
            </label>

            {isCustomDistrict && (
              <div className="sm:col-span-2">
                <Input
                  label="Specify district"
                  required
                  maxLength={80}
                  value={district === OTHER_DISTRICT_VALUE ? customDistrict : district}
                  onChange={(e) => {
                    setDistrict(OTHER_DISTRICT_VALUE);
                    setCustomDistrict(e.target.value);
                  }}
                  placeholder="Enter your district name"
                />
              </div>
            )}

            <Input
              label="City / Town (optional)"
              maxLength={80}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Jaipur, Malviya Nagar"
            />

            <Input
              label="PIN code"
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={6}
              pattern="[1-9][0-9]{5}"
              value={pinCode}
              onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit PIN code"
              error={pinError}
              hint={!pinError && pinCode.length === 6 ? 'Valid Indian PIN code' : undefined}
            />

            {addressPreview.address && (
              <div className="sm:col-span-2 rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] px-3.5 py-2.5 text-[12px] text-[var(--ds-slate)]">
                <span className="font-semibold text-[var(--ds-text)]">Formatted address: </span>
                {addressPreview.address}
              </div>
            )}
          </div>
        </details>

        {/* 3. Royalty Bank & Tax Details */}
        <details
          open={bankStatus === 'reverification_required'}
          aria-labelledby="portal-bank-heading"
          className={cardClass}
        >
          <summary className={summaryClass}>
            <span
              id="portal-bank-heading"
              className="inline-flex items-center gap-2.5 text-[15px] font-semibold text-[var(--ds-text)]"
            >
              <Landmark className="size-4 text-[var(--ds-navy)] shrink-0" aria-hidden="true" />
              Royalty bank &amp; tax
            </span>
            <span className="inline-flex items-center gap-2.5">
              <Status tone={bankStatusTone(bankStatus)} label={bankVerificationLabel(bankStatus)} />
              <ChevronDown
                className="size-4 text-[var(--ds-text-muted)] transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </span>
          </summary>

          <div className="space-y-4 border-t border-[var(--ds-border-subtle)] px-4 pb-5 pt-4 sm:px-5">
            {(bankStatus === 'reverification_required' ||
              (bankStatus === 'verified' && pendingBankChanges)) && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-[var(--radius-control)] border border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)] px-3.5 py-2.5 text-[12px] text-[var(--ds-warning-text)]"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  {bankStatus === 'verified' && pendingBankChanges
                    ? 'Saving bank or UPI changes clears prior verification until Astralink re-verifies your updated payout details.'
                    : 'Your updated bank details are awaiting verification by Astralink before royalty settlement.'}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Account holder name"
                maxLength={120}
                value={accountHolderName}
                onChange={(e) => setAccountHolderName(e.target.value)}
                placeholder="Name as on bank passbook"
              />
              <Input
                label="Bank name"
                maxLength={120}
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. State Bank of India, HDFC Bank"
              />

              {/* Account Number with Mobile-Friendly Show/Hide Toggle */}
              <div className="space-y-1.5">
                <label
                  htmlFor="portal-bank-account-number"
                  className="block text-[13px] font-medium text-[var(--ds-text)]"
                >
                  Account number
                </label>
                <div className="relative">
                  <input
                    id="portal-bank-account-number"
                    type={showAccountNumber ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={40}
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    placeholder="Enter bank account number"
                    className="w-full min-h-[44px] rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] pl-3.5 pr-11 py-2 font-mono text-[14px] text-[var(--ds-text)] transition-colors focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAccountNumber((v) => !v)}
                    aria-label={showAccountNumber ? 'Hide account number' : 'Show account number'}
                    className="absolute right-1.5 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-[var(--ds-text-muted)] hover:bg-[var(--ds-surface-subtle)] hover:text-[var(--ds-navy)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-navy)]"
                  >
                    {showAccountNumber ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <Input
                label="IFSC code"
                maxLength={11}
                autoCapitalize="characters"
                value={ifscCode}
                onChange={(e) =>
                  setIfscCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11))
                }
                placeholder="e.g. SBIN0001234"
                error={ifscError}
                hint={!ifscError ? ifscLookupStatus || (ifscCode.length === 11 ? 'Valid IFSC format' : undefined) : undefined}
              />

              <label className="block space-y-1.5">
                <span className="block text-[13px] font-medium text-[var(--ds-text)]">
                  Account type
                </span>
                <div className="relative">
                  <select
                    aria-label="Bank account type"
                    value={accountType}
                    onChange={(e) =>
                      setAccountType(e.target.value === 'Current' ? 'Current' : 'Savings')
                    }
                    className={selectClass}
                  >
                    <option value="Savings">Savings</option>
                    <option value="Current">Current</option>
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ds-text-muted)]"
                    aria-hidden="true"
                  />
                </div>
              </label>

              <Input
                label="Branch name (optional)"
                maxLength={120}
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="e.g. MI Road, Jaipur"
              />

              <Input
                label="UPI ID (optional)"
                maxLength={100}
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="e.g. yourname@okaxis"
              />

              <Input
                label="PAN number (optional)"
                maxLength={10}
                autoComplete="off"
                autoCapitalize="characters"
                value={panNumber}
                onChange={(e) =>
                  setPanNumber(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))
                }
                placeholder="e.g. ABCDE1234F"
                error={panError}
                hint={
                  !panError
                    ? author.panNumber
                      ? `Saved: ${maskPanNumber(author.panNumber)}`
                      : 'Private · Used for royalty TDS'
                    : undefined
                }
              />
            </div>

            <p className="flex items-center gap-1.5 text-[11px] text-[var(--ds-text-muted)]">
              <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
              Protected payout &amp; tax data · Visible only to you and authorized Astralink staff.
            </p>
          </div>
        </details>

        {/* 4. Public Author Profile (Biography + Website & Social Links) */}
        <details aria-labelledby="portal-public-heading" className={cardClass}>
          <summary className={summaryClass}>
            <span
              id="portal-public-heading"
              className="inline-flex items-center gap-2.5 text-[15px] font-semibold text-[var(--ds-text)]"
            >
              <Globe className="size-4 text-[var(--ds-navy)] shrink-0" aria-hidden="true" />
              Public author profile
            </span>
            <span className="inline-flex items-center gap-2.5">
              <SectionBadge done={progress.publicDone} optional />
              <ChevronDown
                className="size-4 text-[var(--ds-text-muted)] transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </span>
          </summary>

          <div className="space-y-5 border-t border-[var(--ds-border-subtle)] px-4 pb-5 pt-4 sm:px-5">
            <label className="block space-y-1.5">
              <span className="block text-[13px] font-medium text-[var(--ds-text)]">
                Author biography
              </span>
              <textarea
                rows={4}
                maxLength={4000}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Write a short author bio for your book back cover and reader page"
                className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3.5 py-2.5 text-[14px] leading-relaxed text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
              />
              <div className="flex justify-end text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                {bio.trim().length} / 4000 characters
              </div>
            </label>

            <div className="space-y-3 border-t border-[var(--ds-border-subtle)] pt-4">
              <p className="text-[13px] font-medium text-[var(--ds-text)]">
                Website &amp; social links
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                  placeholder="https://instagram.com/yourhandle"
                />
                <Input
                  label="LinkedIn"
                  type="url"
                  maxLength={240}
                  value={linkedin}
                  onChange={(e) => setLinkedin(e.target.value)}
                  placeholder="https://linkedin.com/in/yourprofile"
                />
                <Input
                  label="Goodreads"
                  type="url"
                  maxLength={240}
                  value={goodreads}
                  onChange={(e) => setGoodreads(e.target.value)}
                  placeholder="https://goodreads.com/author/..."
                />
              </div>
            </div>
          </div>
        </details>

        {/* Sticky Unsaved-Changes Save Bar (Thumb-Friendly on Mobile, Calm Inline on Clean State) */}
        {isDirty ? (
          <div
            data-testid="profile-sticky-save-bar"
            className="sticky bottom-[76px] z-20 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-[var(--ds-navy)]/20 bg-[var(--ds-surface)]/95 px-4 py-3 shadow-[0_8px_24px_-8px_rgba(10,42,102,0.18)] backdrop-blur-md md:bottom-4"
          >
            <span className="text-[13px] font-medium text-[var(--ds-navy)]">
              Unsaved profile changes
            </span>
            <div className="flex items-center gap-2 ml-auto">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                leadingIcon={<RotateCcw className="size-3.5" />}
                onClick={resetDraftFromAuthor}
              >
                Reset
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={busy}
                className="min-h-[44px]"
                leadingIcon={<Check className="size-4" />}
              >
                {busy ? 'Saving…' : 'Save profile'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
            <Button
              type="submit"
              variant="primary"
              loading={busy}
              className="min-h-[46px] w-full sm:w-auto"
              leadingIcon={<Check className="size-4" />}
            >
              {busy ? 'Saving profile…' : 'Save profile'}
            </Button>
          </div>
        )}
      </form>
    </div>
  );
}
