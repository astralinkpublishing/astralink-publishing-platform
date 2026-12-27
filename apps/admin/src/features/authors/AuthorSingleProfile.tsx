import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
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
  Lock,
  Mail,
  Pencil,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  Wallet,
  X,
} from 'lucide-react';
import type { AgreementState } from '../agreements/agreementModel';
import type { Author, CrmState } from './crmModel';
import { BOOK_GENRE_CATEGORIES, updateAuthorPortalEmail } from './crmModel';
import {
  applyAdminBankVerification,
  applyAdminBioUpdate,
  applyAdminFullProfileUpdate,
  applyAdminPublicVisibilityUpdate,
  bankVerificationLabel,
  computeAuthorProfileProgress,
  evaluateAuthorProfileBadges,
  evaluateAuthorProfileCompletion,
  evaluatePublicProfileReadiness,
  hasBankDetailsProvided,
  maskAccountNumber,
  maskPanNumber,
  resolveBankVerificationStatus,
} from './authorProfileModel';
import type { AuthorProfileBadge } from './authorProfileModel';
import type { RoyaltyState } from '../royalties/royaltyModel';
import type { CommercialState } from '../commercial/types';
import AuthorAccountActivationPanel from '../commercial/components/AuthorAccountActivationPanel';
import { updateAuthorActivation } from '../commercial/commercialStore';
import {
  INDIA_STATES,
  composeStructuredAddress,
  getDistrictsForState,
  parseLegacyAddress,
} from '../../../../main/src/lib/indiaLocations';
import { Button, Input, Select, Status } from '@/design-system';
import type { StatusTone } from '@/design-system';
import {
  Disclosure,
  DisclosureContent,
  DisclosureTrigger,
} from '@/components/ui/disclosure';
import { cn } from '@/lib/utils';
import { ConnectedAuthorIdentityAdapter } from '../../backend/repositories';
import { publishingApiUrl } from '../../backend/publishingOperations';
import { hydrateCanonicalAuthor } from '../../firebase/authorPortalStore';
import { money } from '../../domain/workspace';

type Props = {
  author: Author;
  allAuthors: Author[];
  state: CrmState;
  agreements: AgreementState;
  royalties?: RoyaltyState;
  publishedBooksCount?: number;
  previewMode: boolean;
  commercial?: CommercialState;
  onCommercialChange?: (next: CommercialState) => void;
  onChange: (next: CrmState) => void | Promise<void>;
  onBindAuthorPortalEmail?: (authorId: string, email: string) => void | Promise<void>;
  onOpenRoyalties?: (authorId: string) => void;
  getBearerToken?: () => Promise<string | null>;
  defaultActor?: string;
  onBack: () => void;
  onSwitchAuthor: (authorId: string) => void;
};

const nativeSelectClass =
  'w-full min-h-[42px] rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)] disabled:bg-[var(--ds-surface-subtle)] disabled:text-[var(--ds-text-muted)]';

function completionTone(status: 'awaiting_agreement' | 'incomplete' | 'complete'): StatusTone {
  if (status === 'complete') return 'success';
  if (status === 'incomplete') return 'warning';
  return 'neutral';
}

function bankTone(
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

function AdminBadgeIcon({ badge }: { badge: AuthorProfileBadge }) {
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

function compressAdminPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid JPG, PNG, or WebP image file.'));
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
          reject(new Error('Compressed photo is still too large. Choose a smaller image.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function resolveAuthorAddress(a: Author) {
  if (a.addressLine || a.state || a.district || a.city || a.pinCode) {
    return {
      addressLine: a.addressLine ?? '',
      city: a.city ?? '',
      district: a.district ?? '',
      state: a.state ?? '',
      pinCode: a.pinCode ?? '',
    };
  }
  return parseLegacyAddress(a.address, a.location);
}

export default function AuthorSingleProfile({
  author: initialAuthor,
  allAuthors,
  state,
  agreements,
  royalties,
  publishedBooksCount,
  previewMode,
  commercial,
  onCommercialChange,
  onChange,
  onBindAuthorPortalEmail,
  onOpenRoyalties,
  getBearerToken,
  defaultActor = 'Admin',
  onBack,
  onSwitchAuthor,
}: Props) {
  const [liveAuthor, setLiveAuthor] = useState<Author | null>(null);
  const author = useMemo(
    () => (liveAuthor && liveAuthor.id === initialAuthor.id ? liveAuthor : initialAuthor),
    [liveAuthor, initialAuthor],
  );

  // Live hydrate full canonical author record when connected so partial Author Portal saves appear immediately
  useEffect(() => {
    setLiveAuthor(null);
    if (previewMode || !getBearerToken) return;
    const apiBaseUrl = publishingApiUrl();
    if (!apiBaseUrl) return;
    let active = true;
    const adapter = new ConnectedAuthorIdentityAdapter({ apiBaseUrl, getBearerToken });
    void adapter
      .getAdminAuthorProfile(initialAuthor.id)
      .then((res) => {
        if (active && res?.author) {
          setLiveAuthor(hydrateCanonicalAuthor(res.author, initialAuthor));
        }
      })
      .catch(() => {
        // Fallback to workspace author snapshot
      });
    return () => {
      active = false;
    };
  }, [initialAuthor, previewMode, getBearerToken]);

  const [editingProfile, setEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState('');
  const [profileError, setProfileError] = useState('');
  const editorSectionRef = useRef<HTMLElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [compressingPhoto, setCompressingPhoto] = useState(false);

  // Full manual Admin edit state (only Full Name mandatory; all other fields optional)
  const [editName, setEditName] = useState(author.name ?? '');
  const [editPenName, setEditPenName] = useState(author.penName ?? '');
  const [editEmail, setEditEmail] = useState(author.portalEmail ?? '');
  const [editMobile, setEditMobile] = useState(author.mobileNumber ?? '');
  const [editWhatsapp, setEditWhatsapp] = useState(author.whatsappNumber ?? '');
  const [editPhoto, setEditPhoto] = useState<string | null>(author.photo ?? null);
  const [editAddressLine, setEditAddressLine] = useState('');
  const [editStateName, setEditStateName] = useState('');
  const [editDistrict, setEditDistrict] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editPinCode, setEditPinCode] = useState('');
  const [editAccountHolder, setEditAccountHolder] = useState('');
  const [editBankName, setEditBankName] = useState('');
  const [editAccountNumber, setEditAccountNumber] = useState('');
  const [editIfsc, setEditIfsc] = useState('');
  const [editAccountType, setEditAccountType] = useState<'Savings' | 'Current'>('Savings');
  const [editBranchName, setEditBranchName] = useState('');
  const [editUpiId, setEditUpiId] = useState('');
  const [editPanNumber, setEditPanNumber] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editWebsite, setEditWebsite] = useState('');
  const [editInstagram, setEditInstagram] = useState('');
  const [editLinkedin, setEditLinkedin] = useState('');
  const [editGoodreads, setEditGoodreads] = useState('');

  // Inline bio quick edit
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState(author.bio ?? '');
  const [savingBio, setSavingBio] = useState(false);
  const [bioMessage, setBioMessage] = useState('');
  const [bioError, setBioError] = useState('');

  // Public Website "Our Authors" Hard-Lock card state
  const [pubCategory, setPubCategory] = useState(author.category || 'Fiction');
  const [pubRole, setPubRole] = useState(author.role ?? '');
  const [pubDisplayOrder, setPubDisplayOrder] = useState(String(author.displayOrder ?? 9999));
  const [pubSaving, setPubSaving] = useState(false);
  const [pubMessage, setPubMessage] = useState('');
  const [pubError, setPubError] = useState('');

  // Bank verification & reveal
  const [bankOpen, setBankOpen] = useState(false);
  const [revealAccount, setRevealAccount] = useState(false);
  const [revealPan, setRevealPan] = useState(false);
  const [bankSaving, setBankSaving] = useState(false);
  const [bankMessage, setBankMessage] = useState('');
  const [bankError, setBankError] = useState('');

  // Exceptional Account Recovery (preview mode)
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState(author.portalEmail ?? '');
  const [recoveryNotice, setRecoveryNotice] = useState('');
  const [recoveryError, setRecoveryError] = useState('');

  function populateEditorFromAuthor(target: Author) {
    const addr = resolveAuthorAddress(target);
    setEditName(target.name ?? '');
    setEditPenName(target.penName ?? '');
    setEditEmail(target.portalEmail ?? '');
    setEditMobile(target.mobileNumber ?? '');
    setEditWhatsapp(target.whatsappNumber ?? '');
    setEditPhoto(target.photo ?? null);
    setEditAddressLine(addr.addressLine);
    setEditStateName(addr.state);
    setEditDistrict(addr.district);
    setEditCity(addr.city);
    setEditPinCode(addr.pinCode);
    setEditAccountHolder(target.bankDetails?.accountHolderName ?? '');
    setEditBankName(target.bankDetails?.bankName ?? '');
    setEditAccountNumber(target.bankDetails?.accountNumber ?? '');
    setEditIfsc(target.bankDetails?.ifscCode ?? '');
    setEditAccountType(target.bankDetails?.accountType === 'Current' ? 'Current' : 'Savings');
    setEditBranchName(target.bankDetails?.branchName ?? '');
    setEditUpiId(target.bankDetails?.upiId ?? '');
    setEditPanNumber(target.panNumber ?? '');
    setEditBio(target.bio ?? '');
    setEditWebsite(target.socialLinks?.website ?? '');
    setEditInstagram(target.socialLinks?.instagram ?? '');
    setEditLinkedin(target.socialLinks?.linkedin ?? '');
    setEditGoodreads(target.socialLinks?.goodreads ?? '');
  }

  useEffect(() => {
    setEditingProfile(false);
    setProfileNotice('');
    setProfileError('');
    setEditingBio(false);
    setBioDraft(author.bio ?? '');
    setBioMessage('');
    setBioError('');
    setPubCategory(author.category || 'Fiction');
    setPubRole(author.role ?? '');
    setPubDisplayOrder(String(author.displayOrder ?? 9999));
    setPubMessage('');
    setPubError('');
    setBankOpen(false);
    setRevealAccount(false);
    setRevealPan(false);
    setBankMessage('');
    setBankError('');
    setRecoveryOpen(false);
    setRecoveryEmail(author.portalEmail ?? '');
    setRecoveryNotice('');
    setRecoveryError('');
  }, [author.id]);

  useEffect(() => {
    if (!editingBio) setBioDraft(author.bio ?? '');
    setPubCategory(author.category || 'Fiction');
    setPubRole(author.role ?? '');
    setPubDisplayOrder(String(author.displayOrder ?? 9999));
  }, [author.bio, author.category, author.role, author.displayOrder, editingBio]);

  const effectivePublishedCount =
    typeof publishedBooksCount === 'number'
      ? publishedBooksCount
      : typeof author.publishedBooksCount === 'number'
        ? author.publishedBooksCount
        : 0;

  const completion = evaluateAuthorProfileCompletion(author, agreements);
  const progressPercent = computeAuthorProfileProgress(author);
  const publicReadiness = evaluatePublicProfileReadiness(author);
  const badges = evaluateAuthorProfileBadges(author, agreements, effectivePublishedCount);
  const bankStatus = resolveBankVerificationStatus(author);
  const hasBank = hasBankDetailsProvided(author.bankDetails);
  const bank = author.bankDetails;
  const socialEntries = (
    [
      ['Website', author.socialLinks?.website],
      ['Instagram', author.socialLinks?.instagram],
      ['LinkedIn', author.socialLinks?.linkedin],
      ['Goodreads', author.socialLinks?.goodreads],
    ] as Array<[string, string | undefined]>
  ).filter((entry): entry is [string, string] => Boolean(entry[1]));

  const royaltySummary = useMemo(() => {
    const list = (royalties?.statements ?? []).filter((s) => s.authorId === author.id);
    const pendingAmount = list
      .filter((s) => s.publishedToAuthor === true && s.status !== 'Paid' && s.amount > 0)
      .reduce((sum, s) => sum + s.amount, 0);
    const paidAmount = list
      .filter((s) => s.status === 'Paid')
      .reduce((sum, s) => sum + s.amount, 0);
    return {
      totalStatements: list.length,
      pendingAmount,
      paidAmount,
    };
  }, [royalties, author.id]);

  const editStateDistricts = useMemo(
    () => getDistrictsForState(editStateName),
    [editStateName],
  );

  function mergeUpdatedAuthorIntoState(updatedAuthor: Author): CrmState {
    const exists = state.authors.some((a) => a.id === updatedAuthor.id);
    return {
      ...state,
      authors: exists
        ? state.authors.map((a) => (a.id === updatedAuthor.id ? updatedAuthor : a))
        : [...state.authors, updatedAuthor],
    };
  }

  function openFullEditor() {
    populateEditorFromAuthor(author);
    setProfileError('');
    setProfileNotice('');
    setEditingProfile(true);
    setTimeout(() => {
      editorSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  }

  async function handleAdminPhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setProfileError('');
    setCompressingPhoto(true);
    try {
      const compressed = await compressAdminPhoto(file);
      setEditPhoto(compressed);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to process photograph.');
    } finally {
      setCompressingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  }

  async function handleSaveFullProfile(e: FormEvent) {
    e.preventDefault();
    setProfileError('');
    setProfileNotice('');
    setSavingProfile(true);
    try {
      const atIso = new Date().toISOString();
      const composed = composeStructuredAddress({
        addressLine: editAddressLine,
        city: editCity,
        district: editDistrict,
        state: editStateName,
        pinCode: editPinCode,
      });
      const patch = {
        name: editName,
        penName: editPenName,
        portalEmail: editEmail,
        mobileNumber: editMobile,
        whatsappNumber: editWhatsapp,
        addressLine: editAddressLine,
        city: editCity,
        district: editDistrict,
        state: editStateName,
        pinCode: editPinCode,
        address: composed.address,
        location: composed.location,
        panNumber: editPanNumber.trim().toUpperCase(),
        bio: editBio,
        photo: editPhoto,
        socialLinks: {
          website: editWebsite,
          instagram: editInstagram,
          linkedin: editLinkedin,
          goodreads: editGoodreads,
        },
        bankDetails: {
          accountHolderName: editAccountHolder,
          bankName: editBankName,
          accountNumber: editAccountNumber,
          ifscCode: editIfsc.trim().toUpperCase(),
          branchName: editBranchName,
          accountType: editAccountType,
          upiId: editUpiId,
        },
      };

      const apiBaseUrl = !previewMode ? publishingApiUrl() : null;
      if (apiBaseUrl && getBearerToken) {
        const adapter = new ConnectedAuthorIdentityAdapter({ apiBaseUrl, getBearerToken });
        const res = await adapter.updateAdminAuthorProfile(author.id, patch);
        const hydrated = hydrateCanonicalAuthor(res.author, author);
        setLiveAuthor(hydrated);
        await onChange(mergeUpdatedAuthorIntoState(hydrated));
        setEditingProfile(false);
        setProfileNotice(
          res.bankVerificationInvalidated
            ? 'Author profile saved. Updated bank details now require verification.'
            : 'Author profile saved and synced with Author Portal.',
        );
      } else {
        const outcome = applyAdminFullProfileUpdate(
          state.authors.some((a) => a.id === author.id) ? state.authors : [...state.authors, author],
          agreements,
          author.id,
          patch,
          atIso,
        );
        setLiveAuthor(outcome.updated);
        await onChange({ ...state, authors: outcome.authors });
        setEditingProfile(false);
        setProfileNotice(
          outcome.bankVerificationInvalidated
            ? 'Profile saved. Updated bank details require re-verification.'
            : 'Author profile saved.',
        );
      }
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to save author profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSavePublicVisibility(nextVisible: boolean) {
    setPubError('');
    setPubMessage('');
    setPubSaving(true);
    try {
      const orderNum = Number(pubDisplayOrder);
      const input = {
        showOnOurAuthors: nextVisible,
        category: pubCategory,
        role: pubRole,
        displayOrder: Number.isFinite(orderNum) && orderNum >= 1 ? Math.round(orderNum) : undefined,
      };
      const apiBaseUrl = !previewMode ? publishingApiUrl() : null;
      if (apiBaseUrl && getBearerToken) {
        const adapter = new ConnectedAuthorIdentityAdapter({ apiBaseUrl, getBearerToken });
        const res = await adapter.setAdminAuthorPublicVisibility(author.id, input);
        const hydrated = hydrateCanonicalAuthor(res.author, author);
        setLiveAuthor(hydrated);
        await onChange(mergeUpdatedAuthorIntoState(hydrated));
      } else {
        const atIso = new Date().toISOString();
        const outcome = applyAdminPublicVisibilityUpdate(
          state.authors.some((a) => a.id === author.id) ? state.authors : [...state.authors, author],
          author.id,
          input,
          atIso,
        );
        setLiveAuthor(outcome.updated);
        await onChange({ ...state, authors: outcome.authors });
      }
      setPubMessage(
        nextVisible
          ? 'Author is now live on Main Website · Our Authors.'
          : 'Author hidden from Main Website · Our Authors.',
      );
    } catch (err) {
      setPubError(
        err instanceof Error ? err.message : 'Unable to update Our Authors visibility.',
      );
    } finally {
      setPubSaving(false);
    }
  }

  async function handleSaveBio(e: FormEvent) {
    e.preventDefault();
    setBioError('');
    setBioMessage('');
    setSavingBio(true);
    try {
      const atIso = new Date().toISOString();
      const apiBaseUrl = !previewMode ? publishingApiUrl() : null;
      if (!previewMode && (!apiBaseUrl || !getBearerToken)) {
        throw new Error('Could not save the changes. Please try again.');
      }
      if (apiBaseUrl && getBearerToken) {
        const adapter = new ConnectedAuthorIdentityAdapter({ apiBaseUrl, getBearerToken });
        const res = await adapter.updateAdminAuthorBio(author.id, bioDraft);
        const hydrated = hydrateCanonicalAuthor(res.author, author);
        setLiveAuthor(hydrated);
        await onChange(mergeUpdatedAuthorIntoState(hydrated));
      } else {
        const { authors, updated } = applyAdminBioUpdate(state.authors, author.id, bioDraft, atIso);
        setLiveAuthor(updated);
        await onChange({ ...state, authors });
      }
      setEditingBio(false);
      setBioMessage(previewMode ? 'Biography updated for this session.' : 'Biography updated.');
    } catch (err) {
      setBioError(err instanceof Error ? err.message : 'Unable to save biography.');
    } finally {
      setSavingBio(false);
    }
  }

  async function handleBankVerification(decision: 'verify' | 'invalidate') {
    setBankError('');
    setBankMessage('');
    setBankSaving(true);
    try {
      const atIso = new Date().toISOString();
      const apiBaseUrl = !previewMode ? publishingApiUrl() : null;
      if (!previewMode && (!apiBaseUrl || !getBearerToken)) {
        throw new Error('Could not save the changes. Please try again.');
      }
      if (apiBaseUrl && getBearerToken) {
        const adapter = new ConnectedAuthorIdentityAdapter({ apiBaseUrl, getBearerToken });
        const res = await adapter.setAdminBankVerification(author.id, decision);
        const hydrated = hydrateCanonicalAuthor(res.author, author);
        setLiveAuthor(hydrated);
        await onChange(mergeUpdatedAuthorIntoState(hydrated));
      } else {
        const { authors, updated } = applyAdminBankVerification(
          state.authors,
          author.id,
          decision,
          defaultActor,
          atIso,
        );
        setLiveAuthor(updated);
        await onChange({ ...state, authors });
      }
      setBankMessage(
        decision === 'verify'
          ? 'Bank details verified. The "Bank Verified" badge is now live on Author Portal and ready in Royalties.'
          : 'Verification cleared. Details must be re-verified before royalty settlement.',
      );
    } catch (err) {
      setBankError(err instanceof Error ? err.message : 'Unable to update verification status.');
    } finally {
      setBankSaving(false);
    }
  }

  async function handleSaveRecoveryEmail(e: FormEvent) {
    e.preventDefault();
    setRecoveryError('');
    setRecoveryNotice('');
    try {
      const next = updateAuthorPortalEmail(state, author.id, recoveryEmail);
      await onChange(next);
      const updated = next.authors.find((a) => a.id === author.id);
      if (updated?.portalEmail && onBindAuthorPortalEmail) {
        await onBindAuthorPortalEmail(author.id, updated.portalEmail);
      }
      setRecoveryNotice(
        updated?.portalEmail
          ? `Portal account email updated to ${updated.portalEmail}.`
          : 'Portal account email cleared.',
      );
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Unable to update portal email.');
    }
  }

  const initials = (author.name || author.id)
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      {/* Top Bar: Back + Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          size="sm"
          variant="ghost"
          leadingIcon={<ArrowLeft className="size-4" />}
          onClick={onBack}
          className="-ml-2"
        >
          All Authors
        </Button>

        {allAuthors.length > 1 && (
          <div className="w-full sm:w-64">
            <Select
              aria-label="Switch author"
              value={author.id}
              onValueChange={onSwitchAuthor}
              options={allAuthors.map((a) => ({
                value: a.id,
                label: `${a.name} · ${a.id}`,
              }))}
            />
          </div>
        )}
      </div>

      {/* Identity Header with Badges, Progress Bar & Quick Actions */}
      <section
        aria-label="Author identity"
        className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-4 min-w-0">
            <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--ds-border)] bg-[var(--ds-navy-tint)] text-[20px] font-bold text-[var(--ds-navy)] sm:size-[72px]">
              {author.photo ? (
                <img src={author.photo} alt={author.name} className="size-full object-cover" />
              ) : (
                <span aria-hidden="true">{initials || <User className="size-6" />}</span>
              )}
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="truncate text-[22px] font-bold tracking-[-0.02em] text-[var(--ds-text)]">
                  {author.name}
                </h1>
                <Status tone={completionTone(completion.status)} label={completion.label} />
              </div>

              <p className="text-[13px] text-[var(--ds-text-muted)] tabular-nums">
                {author.id}
                {author.penName ? ` · Pen name: ${author.penName}` : ''}
                {author.location ? ` · ${author.location}` : ''}
              </p>

              <p className="text-[12px] text-[var(--ds-slate)]">
                {completion.status === 'complete'
                  ? 'Profile complete · Synced with Author Portal'
                  : `Missing: ${completion.missingItems.join(', ')}`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant={editingProfile ? 'secondary' : 'primary'}
              leadingIcon={editingProfile ? <X className="size-3.5" /> : <Pencil className="size-3.5" />}
              onClick={() => (editingProfile ? setEditingProfile(false) : openFullEditor())}
            >
              {editingProfile ? 'Close Editor' : 'Edit Profile'}
            </Button>
            {onOpenRoyalties && (
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<Wallet className="size-3.5" />}
                trailingIcon={<ArrowUpRight className="size-3.5" />}
                onClick={() => onOpenRoyalties(author.id)}
              >
                Royalties
              </Button>
            )}
          </div>
        </div>

        {/* Badges + Compact Profile Progress Bar */}
        <div className="flex flex-col gap-3 border-t border-[var(--ds-border-subtle)] pt-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Author status badges">
            {badges.map((badge) => (
              <span
                key={badge.id}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badgeToneClasses(badge.tone)}`}
              >
                <AdminBadgeIcon badge={badge} />
                {badge.label}
              </span>
            ))}
            {author.showOnOurAuthors && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C7D7F5] bg-[var(--ds-navy-tint)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ds-navy)]">
                <Globe className="size-3" aria-hidden="true" />
                Live on Our Authors
              </span>
            )}
          </div>

          <div className="w-full shrink-0 space-y-1 sm:w-48">
            <div className="flex items-baseline justify-between gap-2 text-[12px]">
              <span className="font-medium text-[var(--ds-text-muted)]">Profile complete</span>
              <span
                className={`font-semibold tabular-nums ${
                  progressPercent === 100 ? 'text-[var(--ds-success-text)]' : 'text-[var(--ds-navy)]'
                }`}
              >
                {progressPercent}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ds-neutral-bg)]">
              <div
                style={{ width: `${progressPercent}%` }}
                className={cn(
                  'h-full rounded-full',
                  progressPercent === 100 ? 'bg-[var(--ds-success-text)]' : 'bg-[var(--ds-navy)]',
                )}
              />
            </div>
          </div>
        </div>

        {profileNotice && (
          <p className="flex items-center gap-2 text-[12px] font-medium text-[var(--ds-success-text)]" role="status">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            {profileNotice}
          </p>
        )}
        {profileError && (
          <p className="text-[12px] font-medium text-[var(--ds-danger-text)]" role="alert">
            {profileError}
          </p>
        )}
      </section>

      {/* Admin Full Manual Profile Editor (All Author Portal fields, ONLY Full Name mandatory) */}
      {editingProfile && (
        <section
          ref={editorSectionRef}
          aria-label="Edit author profile manually"
          className="rounded-[var(--radius-panel)] border-2 border-[var(--ds-navy)]/25 bg-[var(--ds-surface)] p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ds-border-subtle)] pb-3.5">
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--ds-navy)]">
                Manual Profile Editor (Admin)
              </h2>
              <p className="text-[12px] text-[var(--ds-text-muted)]">
                Only Full Name is required. All other fields are optional and sync directly with Author Portal.
              </p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setEditingProfile(false)}>
              Cancel
            </Button>
          </div>

          <form onSubmit={(e) => void handleSaveFullProfile(e)} className="space-y-6">
            {/* Photo */}
            <div className="flex flex-wrap items-center gap-4 rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3.5">
              <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--ds-border)] bg-[var(--ds-navy-tint)] text-[18px] font-bold text-[var(--ds-navy)]">
                {editPhoto ? (
                  <img src={editPhoto} alt="Preview" className="size-full object-cover" />
                ) : (
                  initials || 'A'
                )}
              </div>
              <div className="space-y-1.5">
                <div className="text-[13px] font-semibold text-[var(--ds-text)]">
                  Author photograph (required for Our Authors)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(e) => void handleAdminPhotoUpload(e)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={compressingPhoto}
                    leadingIcon={<Camera className="size-3.5" />}
                    onClick={() => photoInputRef.current?.click()}
                  >
                    {editPhoto ? 'Replace photo' : 'Upload photo'}
                  </Button>
                  {editPhoto && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      leadingIcon={<Trash2 className="size-3.5" />}
                      onClick={() => setEditPhoto(null)}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* Identity & Contact */}
            <div className="space-y-3">
              <h3 className="text-[13px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Identity &amp; Contact
              </h3>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <Input
                  label="Full name"
                  required
                  maxLength={120}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
                <Input
                  label="Pen name"
                  maxLength={120}
                  value={editPenName}
                  onChange={(e) => setEditPenName(e.target.value)}
                />
                <Input
                  label="Email address"
                  type="email"
                  maxLength={160}
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                />
                <Input
                  label="Mobile number"
                  type="tel"
                  maxLength={30}
                  value={editMobile}
                  onChange={(e) => setEditMobile(e.target.value)}
                />
                <Input
                  label="WhatsApp number"
                  type="tel"
                  maxLength={30}
                  value={editWhatsapp}
                  onChange={(e) => setEditWhatsapp(e.target.value)}
                />
              </div>
            </div>

            {/* Structured Address */}
            <div className="space-y-3 border-t border-[var(--ds-border-subtle)] pt-4">
              <h3 className="text-[13px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Structured Address (State &amp; District)
              </h3>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <Input
                  label="House / street address & locality"
                  maxLength={240}
                  value={editAddressLine}
                  onChange={(e) => setEditAddressLine(e.target.value)}
                  wrapperClassName="sm:col-span-2"
                />
                <label className="block space-y-1">
                  <span className="text-[12px] font-semibold text-[var(--ds-slate)]">
                    State / Union Territory
                  </span>
                  <select
                    aria-label="State or Union Territory"
                    className={nativeSelectClass}
                    value={editStateName}
                    onChange={(e) => {
                      setEditStateName(e.target.value);
                      setEditDistrict('');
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
                    className={nativeSelectClass}
                    disabled={!editStateName}
                    value={editDistrict}
                    onChange={(e) => setEditDistrict(e.target.value)}
                  >
                    <option value="">
                      {editStateName ? 'Select district' : 'Select state first'}
                    </option>
                    {editStateDistricts.map((dist) => (
                      <option key={dist} value={dist}>
                        {dist}
                      </option>
                    ))}
                  </select>
                </label>
                <Input
                  label="City / Town"
                  maxLength={80}
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                />
                <Input
                  label="PIN code"
                  inputMode="numeric"
                  maxLength={6}
                  value={editPinCode}
                  onChange={(e) => setEditPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                />
              </div>
            </div>

            {/* Bank & Tax */}
            <div className="space-y-3 border-t border-[var(--ds-border-subtle)] pt-4">
              <h3 className="text-[13px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Royalty Bank &amp; Tax Details
              </h3>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <Input
                  label="Account holder name"
                  maxLength={120}
                  value={editAccountHolder}
                  onChange={(e) => setEditAccountHolder(e.target.value)}
                />
                <Input
                  label="Bank name"
                  maxLength={120}
                  value={editBankName}
                  onChange={(e) => setEditBankName(e.target.value)}
                />
                <Input
                  label="Account number"
                  maxLength={40}
                  value={editAccountNumber}
                  onChange={(e) => setEditAccountNumber(e.target.value)}
                />
                <Input
                  label="IFSC code"
                  maxLength={11}
                  value={editIfsc}
                  onChange={(e) =>
                    setEditIfsc(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11))
                  }
                />
                <label className="block space-y-1">
                  <span className="text-[12px] font-semibold text-[var(--ds-slate)]">
                    Account type
                  </span>
                  <select
                    aria-label="Account type"
                    className={nativeSelectClass}
                    value={editAccountType}
                    onChange={(e) =>
                      setEditAccountType(e.target.value === 'Current' ? 'Current' : 'Savings')
                    }
                  >
                    <option value="Savings">Savings</option>
                    <option value="Current">Current</option>
                  </select>
                </label>
                <Input
                  label="Branch name"
                  maxLength={120}
                  value={editBranchName}
                  onChange={(e) => setEditBranchName(e.target.value)}
                />
                <Input
                  label="UPI ID"
                  maxLength={100}
                  value={editUpiId}
                  onChange={(e) => setEditUpiId(e.target.value)}
                />
                <Input
                  label="PAN number"
                  maxLength={10}
                  value={editPanNumber}
                  onChange={(e) =>
                    setEditPanNumber(
                      e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10),
                    )
                  }
                  placeholder="e.g. ABCDE1234F"
                />
              </div>
            </div>

            {/* Bio & Social Links */}
            <div className="space-y-3 border-t border-[var(--ds-border-subtle)] pt-4">
              <h3 className="text-[13px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Public Biography &amp; Links
              </h3>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold text-[var(--ds-slate)]">
                  Author biography (15+ characters required for Our Authors)
                </span>
                <textarea
                  rows={4}
                  maxLength={4000}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3.5 py-2.5 text-[14px] leading-relaxed text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
                />
              </label>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <Input
                  label="Website"
                  type="url"
                  maxLength={240}
                  value={editWebsite}
                  onChange={(e) => setEditWebsite(e.target.value)}
                />
                <Input
                  label="Instagram"
                  type="url"
                  maxLength={240}
                  value={editInstagram}
                  onChange={(e) => setEditInstagram(e.target.value)}
                />
                <Input
                  label="LinkedIn"
                  type="url"
                  maxLength={240}
                  value={editLinkedin}
                  onChange={(e) => setEditLinkedin(e.target.value)}
                />
                <Input
                  label="Goodreads"
                  type="url"
                  maxLength={240}
                  value={editGoodreads}
                  onChange={(e) => setEditGoodreads(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--ds-border-subtle)] pt-4">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEditingProfile(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={savingProfile}
                leadingIcon={<Check className="size-4" />}
              >
                Save Full Profile
              </Button>
            </div>
          </form>
        </section>
      )}

      {/* Public Website · Our Authors Visibility Card (with Hard Lock) */}
      <section
        aria-labelledby="author-our-authors-heading"
        className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ds-border-subtle)] pb-4">
          <div className="flex items-center gap-3">
            <Globe className="size-4 shrink-0 text-[var(--ds-navy)]" aria-hidden="true" />
            <div>
              <h2
                id="author-our-authors-heading"
                className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--ds-text)]"
              >
                Main Website · Our Authors
              </h2>
              <p className="mt-0.5 text-[12px] text-[var(--ds-text-muted)]">
                Publishes only public-safe profile fields (Name, Photo, Bio, City/State, Links). Never exposes Bank, PAN, or Contact.
              </p>
            </div>
          </div>
          <Status
            tone={author.showOnOurAuthors ? 'success' : publicReadiness.ready ? 'neutral' : 'warning'}
            label={
              author.showOnOurAuthors
                ? 'Live on Our Authors'
                : publicReadiness.ready
                  ? 'Hidden (Ready)'
                  : 'Locked · Incomplete'
            }
          />
        </div>

        {/* Hard-Lock 3-Point Readiness Checklist */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {[
            { label: 'Full name', ok: publicReadiness.hasName },
            { label: 'Profile photograph', ok: publicReadiness.hasPhoto },
            { label: 'Biography (15+ chars)', ok: publicReadiness.hasBio },
          ].map((item) => (
            <div
              key={item.label}
              className={cn(
                'flex items-center gap-2 rounded-[var(--radius-control)] border px-3 py-2 text-[12px] font-medium',
                item.ok
                  ? 'border-[var(--ds-success-border)] bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]'
                  : 'border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)] text-[var(--ds-warning-text)]',
              )}
            >
              {item.ok ? (
                <Check className="size-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Lock className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{item.label}</span>
            </div>
          ))}
        </div>

        {/* Public Display Metadata */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <Select
            label="Genre category"
            value={pubCategory}
            onValueChange={setPubCategory}
            options={BOOK_GENRE_CATEGORIES.map((c) => ({ value: c, label: c }))}
          />
          <Input
            label="Public role / tagline"
            maxLength={100}
            value={pubRole}
            onChange={(e) => setPubRole(e.target.value)}
            placeholder="e.g. Novelist & Poet"
          />
          <Input
            label="Display order"
            type="number"
            min={1}
            max={9999}
            value={pubDisplayOrder}
            onChange={(e) => setPubDisplayOrder(e.target.value)}
          />
        </div>

        {/* Toggle / Hard-Lock Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ds-border-subtle)] pt-3.5">
          {!publicReadiness.ready && !author.showOnOurAuthors ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--ds-warning-text)]">
                <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                Add {publicReadiness.missing.join(' & ')} to unlock Our Authors visibility.
              </span>
              <Button size="sm" variant="secondary" onClick={openFullEditor}>
                Add missing details
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              {author.showOnOurAuthors ? (
                <>
                  <Button
                    size="sm"
                    variant="primary"
                    loading={pubSaving}
                    onClick={() => void handleSavePublicVisibility(true)}
                  >
                    Save Public Display Settings
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={pubSaving}
                    onClick={() => void handleSavePublicVisibility(false)}
                  >
                    Hide from Our Authors
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  loading={pubSaving}
                  disabled={!publicReadiness.ready}
                  leadingIcon={<Globe className="size-3.5" />}
                  onClick={() => void handleSavePublicVisibility(true)}
                >
                  Enable on Our Authors
                </Button>
              )}
            </div>
          )}
        </div>

        {pubError && (
          <p className="text-[12px] font-medium text-[var(--ds-danger-text)]" role="alert">
            {pubError}
          </p>
        )}
        {pubMessage && (
          <p className="text-[12px] font-medium text-[var(--ds-success-text)]" role="status">
            {pubMessage}
          </p>
        )}
      </section>

      {/* Personal Information (Synced with Author Portal) */}
      <section
        aria-labelledby="author-personal-heading"
        className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-[var(--ds-border-subtle)]">
          <div>
            <h2
              id="author-personal-heading"
              className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--ds-text)]"
            >
              Personal Information
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--ds-text-muted)]">
              Synced bidirectionally with Author Portal · My Profile.
            </p>
          </div>
          <Button size="sm" variant="ghost" leadingIcon={<Pencil className="size-3.5" />} onClick={openFullEditor}>
            Edit
          </Button>
        </div>

        <dl className="mt-4 grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
              Full name
            </dt>
            <dd className="mt-1 text-[14px] font-medium text-[var(--ds-text)]">
              {author.name || 'Not provided'}
            </dd>
          </div>

          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
              Pen name
            </dt>
            <dd className="mt-1 text-[14px] text-[var(--ds-text)]">
              {author.penName || <span className="text-[var(--ds-text-muted)]">Not set</span>}
            </dd>
          </div>

          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
              Email address
            </dt>
            <dd className="mt-1 text-[14px] text-[var(--ds-text)] break-all">
              {author.portalEmail || (
                <span className="text-[var(--ds-text-muted)]">Not provided</span>
              )}
            </dd>
          </div>

          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
              Mobile number
            </dt>
            <dd className="mt-1 text-[14px] tabular-nums text-[var(--ds-text)]">
              {author.mobileNumber || (
                <span className="text-[var(--ds-text-muted)]">Not provided</span>
              )}
            </dd>
          </div>

          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
              WhatsApp number
            </dt>
            <dd className="mt-1 text-[14px] tabular-nums text-[var(--ds-text)]">
              {author.whatsappNumber || (
                <span className="text-[var(--ds-text-muted)]">Same as mobile / not provided</span>
              )}
            </dd>
          </div>

          {(author.state || author.district || author.pinCode) && (
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                State · District · PIN
              </dt>
              <dd className="mt-1 text-[14px] text-[var(--ds-text)]">
                {[author.district, author.state, author.pinCode].filter(Boolean).join(' · ')}
              </dd>
            </div>
          )}

          <div className="sm:col-span-2">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
              Address &amp; location
            </dt>
            <dd className="mt-1 text-[14px] text-[var(--ds-text)]">
              {author.address || author.location || (
                <span className="text-[var(--ds-text-muted)]">Not provided</span>
              )}
            </dd>
          </div>

          {socialEntries.length > 0 && (
            <div className="sm:col-span-2">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Website &amp; social links
              </dt>
              <dd className="mt-1.5 flex flex-wrap gap-2">
                {socialEntries.map(([label, href]) => (
                  <a
                    key={label}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] px-3 py-1 text-[12px] font-medium text-[var(--ds-navy)] hover:underline"
                  >
                    <Globe className="size-3" aria-hidden="true" />
                    {label}
                  </a>
                ))}
              </dd>
            </div>
          )}
        </dl>
      </section>

      {/* Author Biography (Quick Inline Admin Editing) */}
      <section
        aria-labelledby="author-bio-heading"
        className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--ds-border-subtle)]">
          <div>
            <h2
              id="author-bio-heading"
              className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--ds-text)]"
            >
              Author Biography
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--ds-text-muted)]">
              Used for book back covers and Our Authors listing. Edits sync directly with Author Portal.
            </p>
          </div>

          {!editingBio && (
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<Pencil className="size-3.5" />}
              onClick={() => {
                setBioDraft(author.bio ?? '');
                setBioMessage('');
                setBioError('');
                setEditingBio(true);
              }}
            >
              Edit Bio
            </Button>
          )}
        </div>

        <div className="mt-4">
          {editingBio ? (
            <form onSubmit={(e) => void handleSaveBio(e)} className="space-y-3">
              <label className="block">
                <span className="sr-only">Author biography</span>
                <textarea
                  rows={5}
                  maxLength={4000}
                  value={bioDraft}
                  onChange={(e) => setBioDraft(e.target.value)}
                  placeholder="Write or refine the author's biography…"
                  className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3.5 py-2.5 text-[14px] leading-relaxed text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
                />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] tabular-nums text-[var(--ds-text-muted)]">
                  {bioDraft.trim().length} / 4000 characters
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setEditingBio(false);
                      setBioDraft(author.bio ?? '');
                      setBioError('');
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    loading={savingBio}
                    leadingIcon={<Check className="size-3.5" />}
                  >
                    Save Biography
                  </Button>
                </div>
              </div>
            </form>
          ) : author.bio?.trim() ? (
            <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--ds-text)]">
              {author.bio}
            </p>
          ) : (
            <p className="text-[13px] text-[var(--ds-text-muted)]">
              No biography added yet. The author can write one in My Profile, or you can click Edit Bio above.
            </p>
          )}

          {bioError && (
            <p className="mt-3 text-[12px] font-medium text-[var(--ds-danger-text)]" role="alert">
              {bioError}
            </p>
          )}
          {bioMessage && (
            <p className="mt-3 text-[12px] font-medium text-[var(--ds-success-text)]" role="status">
              {bioMessage}
            </p>
          )}
        </div>
      </section>

      {/* Bank, Tax & Royalty Payout Verification Card */}
      <Disclosure
        open={bankOpen || bankStatus === 'pending_verification' || bankStatus === 'reverification_required'}
        onOpenChange={setBankOpen}
        className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]"
      >
        <DisclosureTrigger>
          <button
            type="button"
            className="flex min-h-[60px] w-full items-center justify-between gap-3 px-6 py-4 text-left transition-colors hover:bg-[var(--ds-surface-hover)] rounded-[var(--radius-panel)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-navy)]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Landmark className="size-4 shrink-0 text-[var(--ds-navy)]" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-[15px] font-semibold text-[var(--ds-text)]">
                  Bank, Tax &amp; Royalty Payouts
                </div>
                <div className="text-[12px] text-[var(--ds-text-muted)]">
                  Private payout details · Verify here to display Bank Verified badge &amp; enable Royalties
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <Status tone={bankTone(bankStatus)} label={bankVerificationLabel(bankStatus)} />
              <ChevronDown
                className={cn(
                  'size-4 text-[var(--ds-text-muted)] transition-transform duration-200',
                  (bankOpen || bankStatus === 'pending_verification' || bankStatus === 'reverification_required') &&
                    'rotate-180',
                )}
                aria-hidden="true"
              />
            </div>
          </button>
        </DisclosureTrigger>

        <DisclosureContent>
          <div className="border-t border-[var(--ds-border-subtle)] px-6 py-5 space-y-5">
            {bankStatus === 'reverification_required' && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3.5 py-2.5 text-[12px] text-[var(--ds-danger-text)]"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  Payout details were updated. Re-verify these bank details before releasing any royalty settlement.
                </span>
              </div>
            )}

            {hasBank ? (
              <>
                <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                      Account holder name
                    </dt>
                    <dd className="mt-1 text-[14px] font-medium text-[var(--ds-text)]">
                      {bank?.accountHolderName || 'Not provided'}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                      Bank name
                    </dt>
                    <dd className="mt-1 text-[14px] text-[var(--ds-text)]">
                      {bank?.bankName || 'Not provided'}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                      Account number
                    </dt>
                    <dd className="mt-1 flex items-center gap-2 text-[14px] font-mono tabular-nums text-[var(--ds-text)]">
                      <span>
                        {revealAccount
                          ? bank?.accountNumber || 'Not provided'
                          : maskAccountNumber(bank?.accountNumber)}
                      </span>
                      {bank?.accountNumber && (
                        <button
                          type="button"
                          onClick={() => setRevealAccount((v) => !v)}
                          aria-label={revealAccount ? 'Hide account number' : 'Reveal account number'}
                          className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-sans text-[11px] font-medium text-[var(--ds-navy)] hover:bg-[var(--ds-navy-tint)]"
                        >
                          {revealAccount ? (
                            <>
                              <EyeOff className="size-3" /> Hide
                            </>
                          ) : (
                            <>
                              <Eye className="size-3" /> Show
                            </>
                          )}
                        </button>
                      )}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                      IFSC code
                    </dt>
                    <dd className="mt-1 text-[14px] font-mono text-[var(--ds-text)]">
                      {bank?.ifscCode || 'Not provided'}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                      Account type
                    </dt>
                    <dd className="mt-1 text-[14px] text-[var(--ds-text)]">
                      {bank?.accountType || 'Savings'}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                      Branch name
                    </dt>
                    <dd className="mt-1 text-[14px] text-[var(--ds-text)]">
                      {bank?.branchName || 'Not provided'}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                      UPI ID
                    </dt>
                    <dd className="mt-1 text-[14px] font-mono text-[var(--ds-text)]">
                      {bank?.upiId || 'Not provided'}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                      PAN number
                    </dt>
                    <dd className="mt-1 flex items-center gap-2 text-[14px] font-mono tabular-nums text-[var(--ds-text)]">
                      <span>
                        {revealPan
                          ? author.panNumber || 'Not provided'
                          : maskPanNumber(author.panNumber)}
                      </span>
                      {author.panNumber && (
                        <button
                          type="button"
                          onClick={() => setRevealPan((v) => !v)}
                          aria-label={revealPan ? 'Hide PAN number' : 'Reveal PAN number'}
                          className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-sans text-[11px] font-medium text-[var(--ds-navy)] hover:bg-[var(--ds-navy-tint)]"
                        >
                          {revealPan ? (
                            <>
                              <EyeOff className="size-3" /> Hide
                            </>
                          ) : (
                            <>
                              <Eye className="size-3" /> Show
                            </>
                          )}
                        </button>
                      )}
                    </dd>
                  </div>

                  <div className="sm:col-span-2">
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                      Verification status
                    </dt>
                    <dd className="mt-1 text-[13px] text-[var(--ds-text)]">
                      {bankVerificationLabel(bankStatus)}
                      {bankStatus === 'verified' && author.bankVerifiedAt && (
                        <span className="block text-[11px] text-[var(--ds-text-muted)]">
                          Verified {author.bankVerifiedAt.slice(0, 10)}
                          {author.bankVerifiedBy ? ` by ${author.bankVerifiedBy}` : ''}
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--ds-border-subtle)]">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {bankStatus !== 'verified' ? (
                      <Button
                        size="sm"
                        variant="primary"
                        loading={bankSaving}
                        leadingIcon={<ShieldCheck className="size-4" />}
                        onClick={() => void handleBankVerification('verify')}
                      >
                        Verify Bank Details
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={bankSaving}
                        onClick={() => void handleBankVerification('invalidate')}
                      >
                        Require Re-verification
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={openFullEditor}>
                      Edit Bank Details
                    </Button>
                  </div>

                  {onOpenRoyalties && (
                    <Button
                      size="sm"
                      variant={bankStatus === 'verified' ? 'primary' : 'secondary'}
                      leadingIcon={<Wallet className="size-3.5" />}
                      trailingIcon={<ArrowUpRight className="size-3.5" />}
                      onClick={() => onOpenRoyalties(author.id)}
                    >
                      Open in Royalties
                    </Button>
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[13px] text-[var(--ds-text-muted)]">
                  No bank or UPI details added yet. The author can add payout details in Author Portal → My Profile, or you can add them manually.
                </p>
                <Button size="sm" variant="secondary" onClick={openFullEditor}>
                  Add Bank Details
                </Button>
              </div>
            )}

            {/* Compact Royalty Summary Strip */}
            {onOpenRoyalties && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] px-4 py-3 text-[12px]">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[var(--ds-slate)]">
                  <span>
                    <strong className="text-[var(--ds-text)]">Statements:</strong>{' '}
                    {royaltySummary.totalStatements}
                  </span>
                  <span>
                    <strong className="text-[var(--ds-text)]">Pending payout:</strong>{' '}
                    <span className="tabular-nums">{money(royaltySummary.pendingAmount)}</span>
                  </span>
                  <span>
                    <strong className="text-[var(--ds-text)]">Settled:</strong>{' '}
                    <span className="tabular-nums">{money(royaltySummary.paidAmount)}</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenRoyalties(author.id)}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--ds-navy)] hover:underline"
                >
                  Manage in Royalties <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {bankError && (
              <p className="text-[12px] font-medium text-[var(--ds-danger-text)]" role="alert">
                {bankError}
              </p>
            )}
            {bankMessage && (
              <p className="text-[12px] font-medium text-[var(--ds-success-text)]" role="status">
                {bankMessage}
              </p>
            )}
          </div>
        </DisclosureContent>
      </Disclosure>

      {!previewMode && commercial && onCommercialChange && (
        <Disclosure
          open={recoveryOpen}
          onOpenChange={setRecoveryOpen}
          className="rounded-[var(--radius-panel)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)]"
        >
          <DisclosureTrigger>
            <button
              type="button"
              className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-[var(--radius-panel)] px-6 py-3.5 text-left transition-colors hover:bg-[var(--ds-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-navy)]"
            >
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
                <div>
                  <div className="text-[13px] font-semibold text-[var(--ds-slate)]">
                    Portal Access &amp; Account Controls
                  </div>
                  <div className="text-[11px] text-[var(--ds-text-muted)]">
                    Send portal invite, activate, pause, or review sign-in access
                  </div>
                </div>
              </div>
              <ChevronDown
                className={cn(
                  'size-4 text-[var(--ds-text-muted)] transition-transform duration-200',
                  recoveryOpen && 'rotate-180',
                )}
                aria-hidden="true"
              />
            </button>
          </DisclosureTrigger>
          <DisclosureContent>
            <div className="border-t border-[var(--ds-border-subtle)] p-5">
              <AuthorAccountActivationPanel
                key={author.id}
                authorId={author.id}
                authorEmail={author.portalEmail ?? ''}
                commercial={commercial}
                onCommercialChange={onCommercialChange}
                getBearerToken={getBearerToken}
                previewMode={false}
              />
            </div>
          </DisclosureContent>
        </Disclosure>
      )}

      {/* Exceptional Account Recovery & Security (Preview Mode) */}
      {previewMode && (
        <Disclosure
          open={recoveryOpen}
          onOpenChange={setRecoveryOpen}
          className="rounded-[var(--radius-panel)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)]"
        >
          <DisclosureTrigger>
            <button
              type="button"
              className="flex min-h-[52px] w-full items-center justify-between gap-3 px-6 py-3.5 text-left transition-colors hover:bg-[var(--ds-surface-hover)] rounded-[var(--radius-panel)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-navy)]"
            >
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
                <div>
                  <div className="text-[13px] font-semibold text-[var(--ds-slate)]">
                    Account Recovery &amp; Security
                  </div>
                  <div className="text-[11px] text-[var(--ds-text-muted)]">
                    Restricted administrative tools for exceptional account recovery only
                  </div>
                </div>
              </div>
              <ChevronDown
                className={cn(
                  'size-4 text-[var(--ds-text-muted)] transition-transform duration-200',
                  recoveryOpen && 'rotate-180',
                )}
                aria-hidden="true"
              />
            </button>
          </DisclosureTrigger>

          <DisclosureContent>
            <div className="border-t border-[var(--ds-border-subtle)] px-6 py-5 space-y-5">
              <form onSubmit={handleSaveRecoveryEmail} className="space-y-3">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <Input
                      label="Author Portal sign-in email"
                      type="email"
                      value={recoveryEmail}
                      onChange={(e) => setRecoveryEmail(e.target.value)}
                      placeholder="author@gmail.com"
                      leadingIcon={<Mail className="size-3.5" />}
                    />
                  </div>
                  <Button type="submit" size="sm" variant="secondary">
                    Update email
                  </Button>
                </div>
                {recoveryError && (
                  <p className="text-[12px] font-medium text-[var(--ds-danger-text)]" role="alert">
                    {recoveryError}
                  </p>
                )}
                {recoveryNotice && (
                  <p className="text-[12px] font-medium text-[var(--ds-success-text)]" role="status">
                    {recoveryNotice}
                  </p>
                )}
              </form>

              {(() => {
                const accountRecord = commercial?.accounts.find((a) => a.authorId === author.id);
                if (!accountRecord) return null;
                const isPaused = accountRecord.activationState === 'suspended';
                const isActive = accountRecord.activationState === 'author_workspace_active';
                const statusLabel = isActive ? 'Active' : isPaused ? 'Paused' : 'Not yet active';
                const tone: StatusTone = isActive ? 'success' : isPaused ? 'warning' : 'neutral';

                const handleTogglePortalAccess = () => {
                  if (!commercial || !onCommercialChange || !previewMode) return;
                  setRecoveryError('');
                  setRecoveryNotice('');
                  try {
                    const nextState = isPaused ? 'author_workspace_active' : 'suspended';
                    const updated = updateAuthorActivation(
                      commercial,
                      accountRecord.id,
                      nextState,
                      new Date().toISOString(),
                      undefined,
                      { mode: 'preview' },
                    );
                    onCommercialChange(updated);
                    setRecoveryNotice(
                      nextState === 'suspended'
                        ? 'Author portal access paused.'
                        : 'Author portal access resumed.',
                    );
                  } catch (err) {
                    setRecoveryError(
                      err instanceof Error ? err.message : 'Unable to change portal access.',
                    );
                  }
                };

                return (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ds-border-subtle)] pt-4">
                    <div className="space-y-0.5">
                      <div className="text-[12px] font-semibold text-[var(--ds-text)]">
                        Portal account access
                      </div>
                      <Status tone={tone} label={statusLabel} />
                    </div>
                    {(isActive || isPaused) && (
                      <Button size="sm" variant="secondary" onClick={handleTogglePortalAccess}>
                        {isPaused ? 'Resume portal access' : 'Pause portal access'}
                      </Button>
                    )}
                  </div>
                );
              })()}
            </div>
          </DisclosureContent>
        </Disclosure>
      )}
    </div>
  );
}
