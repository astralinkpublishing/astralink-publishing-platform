import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Camera,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Info,
  Landmark,
  Loader2,
  Pencil,
  Radio,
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
import { BOOK_GENRE_CATEGORIES } from './crmModel';
import {
  applyAdminBankVerification,
  applyAdminBioUpdate,
  applyAdminFullProfileUpdate,
  applyAdminPublicVisibilityUpdate,
  bankVerificationLabel,
  computeAuthorProfileProgress,
  evaluateAuthorProfileCompletion,
  hasBankDetailsProvided,
  maskAccountNumber,
  maskPanNumber,
  resolveBankVerificationStatus,
} from './authorProfileModel';
import { VALID_IFSC_RE, lookupIfscDetails } from './ifscLookup';
import type { RoyaltyState } from '../royalties/royaltyModel';
import type { CommercialState } from '../commercial/types';
import AuthorAccountActivationPanel from '../commercial/components/AuthorAccountActivationPanel';
import {
  INDIA_STATES,
  composeStructuredAddress,
  getDistrictsForState,
  parseLegacyAddress,
} from '../../../../main/src/lib/indiaLocations';
import { Button, Input, Select } from '@/design-system';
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
  onPersistedAuthor?: (author: Author, rawServerRecord?: Record<string, unknown>) => void;
  onBindAuthorPortalEmail?: (authorId: string, email: string) => void | Promise<void>;
  onOpenRoyalties?: (authorId: string) => void;
  getBearerToken?: () => Promise<string | null>;
  defaultActor?: string;
  onBack: () => void;
  onSwitchAuthor: (authorId: string) => void;
};

const nativeSelectClass =
  'w-full min-h-[42px] rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-[13px] text-[#0F172A] focus-visible:border-[#0A2A66] focus-visible:outline-none disabled:bg-[#F8FAFC] disabled:text-[#94A3B8]';

function PillBadge({
  tone,
  label,
}: {
  tone: 'green' | 'blue' | 'amber' | 'red' | 'slate';
  label: string;
}) {
  const cls =
    tone === 'green'
      ? 'bg-[#DCFCE7] text-[#166534] ring-1 ring-[#BBF7D0]'
      : tone === 'blue'
        ? 'bg-[#DBEAFE] text-[#1E40AF] ring-1 ring-[#BFDBFE]'
        : tone === 'amber'
          ? 'bg-[#FEF3C7] text-[#92400E] ring-1 ring-[#FDE68A]'
          : tone === 'red'
            ? 'bg-[#FEE2E2] text-[#991B1B] ring-1 ring-[#FECACA]'
            : 'bg-[#E2E8F0] text-[#475569]';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${cls}`}>
      {label}
    </span>
  );
}

function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        aria-label="Section details"
        onClick={() => setOpen((v) => !v)}
        className="grid size-5 place-items-center rounded-full text-[#475569] transition hover:bg-white/90 hover:text-[#0A2A66]"
      >
        <Info className="size-3.5" />
      </button>
      {open && (
        <span className="absolute left-0 top-7 z-30 w-72 rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs font-normal leading-relaxed text-[#334155] shadow-lg">
          {text}
        </span>
      )}
    </span>
  );
}

function compressAdminPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Select a JPG, PNG, or WebP image.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read image.'));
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
          reject(new Error('Canvas unavailable.'));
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
  previewMode,
  commercial,
  onCommercialChange,
  onChange,
  onPersistedAuthor,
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
      .catch(() => undefined);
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

  // Manual Editor state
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
  const [ifscFetching, setIfscFetching] = useState(false);
  const [ifscHint, setIfscHint] = useState('');
  const [editAccountType, setEditAccountType] = useState<'Savings' | 'Current'>('Savings');
  const [editBranchName, setEditBranchName] = useState('');
  const [editUpiId, setEditUpiId] = useState('');
  const [editPanNumber, setEditPanNumber] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editWebsite, setEditWebsite] = useState('');
  const [editInstagram, setEditInstagram] = useState('');
  const [editLinkedin, setEditLinkedin] = useState('');
  const [editGoodreads, setEditGoodreads] = useState('');

  // Bank & Royalty Portal Access state
  const [revealAccount, setRevealAccount] = useState(false);
  const [revealPan, setRevealPan] = useState(false);
  const [bankSaving, setBankSaving] = useState(false);
  const [royaltyAccessSaving, setRoyaltyAccessSaving] = useState(false);
  const [royaltyPulse, setRoyaltyPulse] = useState(false);
  const [bankMessage, setBankMessage] = useState('');
  const [bankError, setBankError] = useState('');

  // Main Website Profile state (Bottom Section)
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState(author.bio ?? '');
  const [savingBio, setSavingBio] = useState(false);
  const [pubCategory, setPubCategory] = useState(author.category || 'Fiction');
  const [pubRole, setPubRole] = useState(author.role ?? '');
  const [pubDisplayOrder, setPubDisplayOrder] = useState(String(author.displayOrder ?? 9999));
  const [pubSaving, setPubSaving] = useState(false);
  const [livePulse, setLivePulse] = useState(false);
  const [pubMessage, setPubMessage] = useState('');
  const [pubError, setPubError] = useState('');

  const [recoveryOpen, setRecoveryOpen] = useState(false);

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
    setIfscHint('');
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
    setPubCategory(author.category || 'Fiction');
    setPubRole(author.role ?? '');
    setPubDisplayOrder(String(author.displayOrder ?? 9999));
    setPubMessage('');
    setPubError('');
    setRevealAccount(false);
    setRevealPan(false);
    setBankMessage('');
    setBankError('');
    setRoyaltyPulse(false);
    setLivePulse(false);
  }, [author.id]);

  // Auto-fill Bank & Branch when 11-char IFSC is entered in Admin Editor
  useEffect(() => {
    if (!editingProfile) return;
    const code = editIfsc.trim().toUpperCase();
    if (!VALID_IFSC_RE.test(code)) {
      setIfscHint('');
      return;
    }
    let cancelled = false;
    setIfscFetching(true);
    void lookupIfscDetails(code, !previewMode ? publishingApiUrl() : null).then((info) => {
      if (cancelled) return;
      setIfscFetching(false);
      if (info) {
        setEditBankName(info.bankName);
        if (info.branchName) setEditBranchName(info.branchName);
        setIfscHint(
          info.branchName ? `${info.bankName} · ${info.branchName}` : info.bankName,
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [editIfsc, editingProfile, previewMode]);

  const completion = evaluateAuthorProfileCompletion(author, agreements);
  const progressPercent = computeAuthorProfileProgress(author);
  const bankStatus = resolveBankVerificationStatus(author);
  const hasBank = hasBankDetailsProvided(author.bankDetails);
  const bank = author.bankDetails;
  const isRoyaltyAccessActive = Boolean(author.royaltyPortalAccess);
  const isWebsiteLive = Boolean(author.showOnOurAuthors);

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

  async function syncPersistedAuthor(
    hydrated: Author,
    rawServerRecord?: Record<string, unknown>,
  ) {
    setLiveAuthor(hydrated);
    if (onPersistedAuthor) {
      onPersistedAuthor(hydrated, rawServerRecord);
    } else {
      await onChange(mergeUpdatedAuthorIntoState(hydrated));
    }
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
        allowIncomplete: true,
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
        await syncPersistedAuthor(hydrated, res.author as Record<string, unknown>);
        setEditingProfile(false);
        setProfileNotice('Profile saved.');
      } else {
        const outcome = applyAdminFullProfileUpdate(
          state.authors.some((a) => a.id === author.id)
            ? state.authors
            : [...state.authors, author],
          agreements,
          author.id,
          patch,
          atIso,
        );
        setLiveAuthor(outcome.updated);
        await onChange({ ...state, authors: outcome.authors });
        setEditingProfile(false);
        setProfileNotice('Profile saved.');
      }
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleBankVerification(decision: 'verify' | 'invalidate') {
    setBankError('');
    setBankMessage('');
    setBankSaving(true);
    try {
      const atIso = new Date().toISOString();
      const apiBaseUrl = !previewMode ? publishingApiUrl() : null;
      if (apiBaseUrl && getBearerToken) {
        const adapter = new ConnectedAuthorIdentityAdapter({ apiBaseUrl, getBearerToken });
        const res = await adapter.setAdminBankVerification(author.id, decision);
        const hydrated = hydrateCanonicalAuthor(res.author, author);
        await syncPersistedAuthor(hydrated, res.author as Record<string, unknown>);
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
      setBankMessage(decision === 'verify' ? 'Bank details verified.' : 'Verification reset.');
    } catch (err) {
      setBankError(err instanceof Error ? err.message : 'Unable to update verification.');
    } finally {
      setBankSaving(false);
    }
  }

  async function handleToggleRoyaltyAccess(nextEnabled: boolean) {
    setBankError('');
    setBankMessage('');
    setRoyaltyAccessSaving(true);
    try {
      const atIso = new Date().toISOString();
      const apiBaseUrl = !previewMode ? publishingApiUrl() : null;
      if (apiBaseUrl && getBearerToken) {
        const adapter = new ConnectedAuthorIdentityAdapter({ apiBaseUrl, getBearerToken });
        const res = await adapter.setAdminRoyaltyPortalAccess(author.id, nextEnabled);
        const hydrated = hydrateCanonicalAuthor(res.author, author);
        await syncPersistedAuthor(hydrated, res.author as Record<string, unknown>);
      } else {
        const updated: Author = {
          ...author,
          royaltyPortalAccess: nextEnabled,
          royaltyPortalGrantedAt: nextEnabled ? atIso : undefined,
        };
        setLiveAuthor(updated);
        await onChange(mergeUpdatedAuthorIntoState(updated));
      }
      if (nextEnabled) {
        setRoyaltyPulse(true);
        setTimeout(() => setRoyaltyPulse(false), 1800);
        setBankMessage('Royalty Dashboard access granted.');
      } else {
        setBankMessage('Royalty Dashboard access paused.');
      }
    } catch (err) {
      setBankError(err instanceof Error ? err.message : 'Unable to update Royalty access.');
    } finally {
      setRoyaltyAccessSaving(false);
    }
  }

  async function handleSaveBio(e: FormEvent) {
    e.preventDefault();
    setPubError('');
    setPubMessage('');
    setSavingBio(true);
    try {
      const atIso = new Date().toISOString();
      const apiBaseUrl = !previewMode ? publishingApiUrl() : null;
      if (apiBaseUrl && getBearerToken) {
        const adapter = new ConnectedAuthorIdentityAdapter({ apiBaseUrl, getBearerToken });
        const res = await adapter.updateAdminAuthorBio(author.id, bioDraft);
        const hydrated = hydrateCanonicalAuthor(res.author, author);
        await syncPersistedAuthor(hydrated, res.author as Record<string, unknown>);
      } else {
        const { authors, updated } = applyAdminBioUpdate(state.authors, author.id, bioDraft, atIso);
        setLiveAuthor(updated);
        await onChange({ ...state, authors });
      }
      setEditingBio(false);
      setPubMessage('Biography saved.');
    } catch (err) {
      setPubError(err instanceof Error ? err.message : 'Unable to save biography.');
    } finally {
      setSavingBio(false);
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
        allowIncomplete: true,
        category: pubCategory,
        role: pubRole,
        displayOrder: Number.isFinite(orderNum) && orderNum >= 1 ? Math.round(orderNum) : undefined,
      };
      const apiBaseUrl = !previewMode ? publishingApiUrl() : null;
      if (apiBaseUrl && getBearerToken) {
        const adapter = new ConnectedAuthorIdentityAdapter({ apiBaseUrl, getBearerToken });
        const res = await adapter.setAdminAuthorPublicVisibility(author.id, input);
        const hydrated = hydrateCanonicalAuthor(res.author, author);
        await syncPersistedAuthor(hydrated, res.author as Record<string, unknown>);
      } else {
        const atIso = new Date().toISOString();
        const outcome = applyAdminPublicVisibilityUpdate(
          state.authors.some((a) => a.id === author.id)
            ? state.authors
            : [...state.authors, author],
          author.id,
          input,
          atIso,
        );
        setLiveAuthor(outcome.updated);
        await onChange({ ...state, authors: outcome.authors });
      }
      if (nextVisible) {
        setLivePulse(true);
        setTimeout(() => setLivePulse(false), 1800);
        setPubMessage('Author is now Live on Main Website.');
      } else {
        setPubMessage('Removed from Main Website.');
      }
    } catch (err) {
      setPubError(err instanceof Error ? err.message : 'Unable to update Main Website status.');
    } finally {
      setPubSaving(false);
    }
  }

  const initials = (author.name || author.id)
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-8">
      {/* Top Bar */}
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

      {/* Compact Identity Header */}
      <section
        aria-label="Author identity"
        className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]"
      >
        <div className="flex flex-col gap-4 bg-gradient-to-r from-[#EEF3FB] via-[#F5F8FD] to-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4 min-w-0">
            <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-[#0A2A66] text-lg font-bold text-white shadow-sm">
              {author.photo ? (
                <img src={author.photo} alt={author.name} className="size-full object-cover" />
              ) : (
                <span>{initials || <User className="size-6" />}</span>
              )}
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-bold tracking-tight text-[#0F172A]">
                  {author.name}
                </h1>
                <PillBadge
                  tone={completion.status === 'complete' ? 'green' : 'amber'}
                  label={`${progressPercent}% Profile`}
                />
              </div>
              <p className="text-xs font-medium text-[#64748B] tabular-nums">
                {author.id}
                {author.penName ? ` · ${author.penName}` : ''}
                {author.location ? ` · ${author.location}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isRoyaltyAccessActive && <PillBadge tone="green" label="Royalty Portal Live" />}
            {isWebsiteLive && <PillBadge tone="blue" label="Main Website Live" />}
            <Button
              size="sm"
              variant={editingProfile ? 'secondary' : 'primary'}
              leadingIcon={
                editingProfile ? <X className="size-3.5" /> : <Pencil className="size-3.5" />
              }
              onClick={() => (editingProfile ? setEditingProfile(false) : openFullEditor())}
            >
              {editingProfile ? 'Close' : 'Edit Profile'}
            </Button>
          </div>
        </div>

        {(profileNotice || profileError) && (
          <div className="border-t border-[#EEF2F6] px-5 py-2.5">
            {profileNotice && (
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#166534]" role="status">
                <CheckCircle2 className="size-3.5" /> {profileNotice}
              </p>
            )}
            {profileError && (
              <p className="text-xs font-semibold text-[#B42318]" role="alert">
                {profileError}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Admin Full Editor Drawer */}
      {editingProfile && (
        <section
          ref={editorSectionRef}
          aria-label="Edit author profile"
          className="overflow-hidden rounded-2xl border-2 border-[#0A2A66]/25 bg-white shadow-md"
        >
          <div className="flex items-center justify-between border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#0F172A]">Edit Author Profile</h2>
              <InfoTip text="Only Full Name is mandatory. Entering an 11-character IFSC code automatically fills Bank Name and Branch." />
            </div>
            <Button size="sm" variant="ghost" onClick={() => setEditingProfile(false)}>
              Cancel
            </Button>
          </div>

          <form onSubmit={(e) => void handleSaveFullProfile(e)} className="p-5 space-y-5">
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#0A2A66] text-base font-bold text-white">
                {editPhoto ? (
                  <img src={editPhoto} alt="Preview" className="size-full object-cover" />
                ) : (
                  initials || 'A'
                )}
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
                  {editPhoto ? 'Change Photo' : 'Upload Photo'}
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
                label="Email"
                type="email"
                maxLength={160}
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
              />
              <Input
                label="Mobile"
                type="tel"
                maxLength={30}
                value={editMobile}
                onChange={(e) => setEditMobile(e.target.value)}
              />
              <Input
                label="WhatsApp"
                type="tel"
                maxLength={30}
                value={editWhatsapp}
                onChange={(e) => setEditWhatsapp(e.target.value)}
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
              />
              <Input
                label="Street address"
                maxLength={240}
                value={editAddressLine}
                onChange={(e) => setEditAddressLine(e.target.value)}
                wrapperClassName="sm:col-span-2"
              />
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#334155]">State / UT</span>
                <select
                  className={nativeSelectClass}
                  value={editStateName}
                  onChange={(e) => {
                    setEditStateName(e.target.value);
                    setEditDistrict('');
                  }}
                >
                  <option value="">Select state</option>
                  {INDIA_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#334155]">District</span>
                <select
                  className={nativeSelectClass}
                  disabled={!editStateName}
                  value={editDistrict}
                  onChange={(e) => setEditDistrict(e.target.value)}
                >
                  <option value="">Select district</option>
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

            {/* Bank Fields with Auto-IFSC */}
            <div className="grid grid-cols-1 gap-3.5 border-t border-[#EEF2F6] pt-4 sm:grid-cols-2">
              <Input
                label="Account holder name"
                maxLength={120}
                value={editAccountHolder}
                onChange={(e) => setEditAccountHolder(e.target.value)}
              />
              <div>
                <Input
                  label="IFSC code (Auto-fills Bank & Branch)"
                  maxLength={11}
                  value={editIfsc}
                  onChange={(e) =>
                    setEditIfsc(
                      e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11),
                    )
                  }
                  placeholder="e.g. HDFC0001234"
                />
                {ifscFetching && (
                  <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#0A2A66]">
                    <Loader2 className="size-3 animate-spin" /> Detecting bank…
                  </span>
                )}
                {!ifscFetching && ifscHint && (
                  <span className="mt-1 block text-[11px] font-medium text-[#166534]">
                    Auto-detected: {ifscHint}
                  </span>
                )}
              </div>
              <Input
                label="Bank name"
                maxLength={120}
                value={editBankName}
                onChange={(e) => setEditBankName(e.target.value)}
              />
              <Input
                label="Branch name"
                maxLength={120}
                value={editBranchName}
                onChange={(e) => setEditBranchName(e.target.value)}
              />
              <Input
                label="Account number"
                maxLength={40}
                value={editAccountNumber}
                onChange={(e) => setEditAccountNumber(e.target.value)}
              />
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#334155]">Account type</span>
                <select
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
                label="UPI ID"
                maxLength={100}
                value={editUpiId}
                onChange={(e) => setEditUpiId(e.target.value)}
              />
            </div>

            {/* Bio & Links */}
            <div className="space-y-3 border-t border-[#EEF2F6] pt-4">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#334155]">Biography</span>
                <textarea
                  rows={3}
                  maxLength={4000}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
                />
              </label>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <Input
                  label="Website"
                  type="url"
                  value={editWebsite}
                  onChange={(e) => setEditWebsite(e.target.value)}
                />
                <Input
                  label="Instagram"
                  type="url"
                  value={editInstagram}
                  onChange={(e) => setEditInstagram(e.target.value)}
                />
                <Input
                  label="LinkedIn"
                  type="url"
                  value={editLinkedin}
                  onChange={(e) => setEditLinkedin(e.target.value)}
                />
                <Input
                  label="Goodreads"
                  type="url"
                  value={editGoodreads}
                  onChange={(e) => setEditGoodreads(e.target.value)}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#EEF2F6] pt-4">
              <Button type="button" variant="secondary" onClick={() => setEditingProfile(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={savingProfile}
                leadingIcon={<Check className="size-4" />}
              >
                Save Changes
              </Button>
            </div>
          </form>
        </section>
      )}

      {/* ==================================================================== */}
      {/* SECTION 1 (TOP): PERSONAL INFORMATION                                */}
      {/* ==================================================================== */}
      <section
        aria-labelledby="author-personal-heading"
        className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <User className="size-4" />
            </span>
            <h2 id="author-personal-heading" className="text-sm font-semibold text-[#0F172A]">
              1. Personal Information
            </h2>
            <InfoTip text="Synced bidirectionally with Author Portal · My Profile." />
          </div>
          <Button
            size="sm"
            variant="ghost"
            leadingIcon={<Pencil className="size-3.5" />}
            onClick={openFullEditor}
          >
            Edit
          </Button>
        </div>

        <dl className="grid grid-cols-1 gap-x-8 gap-y-4 p-5 sm:grid-cols-2">
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Full Name
            </dt>
            <dd className="mt-0.5 text-sm font-semibold text-[#0F172A]">
              {author.name || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Pen Name
            </dt>
            <dd className="mt-0.5 text-sm text-[#0F172A]">{author.penName || '—'}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Email
            </dt>
            <dd className="mt-0.5 break-all text-sm text-[#0F172A]">
              {author.portalEmail || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Mobile / WhatsApp
            </dt>
            <dd className="mt-0.5 text-sm tabular-nums text-[#0F172A]">
              {[author.mobileNumber, author.whatsappNumber]
                .filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
                .join(' · ') || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Address &amp; Location
            </dt>
            <dd className="mt-0.5 text-sm text-[#0F172A]">
              {author.address || author.location || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              PAN Number
            </dt>
            <dd className="mt-0.5 flex items-center gap-2 font-mono text-sm text-[#0F172A]">
              <span>
                {revealPan ? author.panNumber || '—' : maskPanNumber(author.panNumber)}
              </span>
              {author.panNumber && (
                <button
                  type="button"
                  onClick={() => setRevealPan((v) => !v)}
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-sans text-xs font-medium text-[#0A2A66] hover:bg-[#EEF3FB]"
                >
                  {revealPan ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                  <span>{revealPan ? 'Hide' : 'Show'}</span>
                </button>
              )}
            </dd>
          </div>
        </dl>
      </section>

      {/* ==================================================================== */}
      {/* SECTION 2 (MIDDLE): BANK DETAILS & ROYALTY PORTAL ACCESS             */}
      {/* ==================================================================== */}
      <section
        aria-labelledby="author-bank-heading"
        className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <Landmark className="size-4" />
            </span>
            <h2 id="author-bank-heading" className="text-sm font-semibold text-[#0F172A]">
              2. Bank Account Details &amp; Royalty Access
            </h2>
            <InfoTip text="Verify author bank details and grant immediate Royalty Dashboard access regardless of book project stage (displays ₹0 / Pending until statements are published)." />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PillBadge
              tone={
                bankStatus === 'verified'
                  ? 'green'
                  : bankStatus === 'reverification_required'
                    ? 'red'
                    : bankStatus === 'pending_verification'
                      ? 'amber'
                      : 'slate'
              }
              label={bankVerificationLabel(bankStatus)}
            />
          </div>
        </div>

        <div className="p-5 space-y-5">
          {bankStatus === 'reverification_required' && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#991B1B]"
            >
              <AlertTriangle className="size-4 shrink-0" />
              <span>Bank details were modified — re-verify before payout.</span>
            </div>
          )}

          {hasBank ? (
            <dl className="grid grid-cols-1 gap-x-8 gap-y-4 rounded-xl bg-[#F8FAFC] p-4 sm:grid-cols-3">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Account Holder
                </dt>
                <dd className="mt-0.5 text-sm font-semibold text-[#0F172A]">
                  {bank?.accountHolderName || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  IFSC Code
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold text-[#0A2A66]">
                  {bank?.ifscCode || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Bank &amp; Branch
                </dt>
                <dd className="mt-0.5 text-sm text-[#0F172A]">
                  {[bank?.bankName, bank?.branchName].filter(Boolean).join(' · ') || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Account Number
                </dt>
                <dd className="mt-0.5 flex items-center gap-2 font-mono text-sm text-[#0F172A]">
                  <span>
                    {revealAccount
                      ? bank?.accountNumber || '—'
                      : maskAccountNumber(bank?.accountNumber)}
                  </span>
                  {bank?.accountNumber && (
                    <button
                      type="button"
                      onClick={() => setRevealAccount((v) => !v)}
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-sans text-xs font-medium text-[#0A2A66] hover:bg-white"
                    >
                      {revealAccount ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                      <span>{revealAccount ? 'Hide' : 'Show'}</span>
                    </button>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Account Type
                </dt>
                <dd className="mt-0.5 text-sm text-[#0F172A]">
                  {bank?.accountType || 'Savings'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  UPI ID
                </dt>
                <dd className="mt-0.5 font-mono text-sm text-[#0F172A]">{bank?.upiId || '—'}</dd>
              </div>
            </dl>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3">
              <span className="text-sm text-[#64748B]">No bank details added yet.</span>
              <Button size="sm" variant="secondary" onClick={openFullEditor}>
                Add Bank Details
              </Button>
            </div>
          )}

          {/* Action Row: Bank Verification + Animated Royalty Portal Access Side-by-Side */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF2F6] pt-4">
            <div className="flex flex-wrap items-center gap-2.5">
              {hasBank &&
                (bankStatus !== 'verified' ? (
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
                  <span className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#86EFAC] bg-[#F0FDF4] px-3.5 text-xs font-semibold text-[#166534]">
                    <CheckCircle2 className="size-4" />
                    <span>Bank Verified</span>
                    <button
                      type="button"
                      disabled={bankSaving}
                      onClick={() => void handleBankVerification('invalidate')}
                      className="ml-1.5 underline opacity-75 hover:opacity-100"
                    >
                      Reset
                    </button>
                  </span>
                ))}

              {/* Animated Royalty Portal Access Button (Unconditional, highlighted beside Bank Verification) */}
              <button
                type="button"
                disabled={royaltyAccessSaving}
                onClick={() => void handleToggleRoyaltyAccess(!isRoyaltyAccessActive)}
                className={cn(
                  'group relative inline-flex min-h-10 items-center gap-2.5 overflow-hidden rounded-xl px-4 py-2 text-xs font-semibold transition-all duration-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] disabled:opacity-60',
                  isRoyaltyAccessActive
                    ? 'border border-[#34D399] bg-gradient-to-r from-[#059669] to-[#10B981] text-white shadow-[0_6px_18px_-4px_rgba(16,185,129,0.55)] hover:brightness-105'
                    : 'bg-gradient-to-r from-[#0A2A66] via-[#163E8F] to-[#CE6C2F] text-white shadow-[0_6px_18px_-4px_rgba(10,42,102,0.45)] hover:scale-[1.02] active:scale-[0.99]',
                  royaltyPulse && 'ring-4 ring-[#34D399]/50 scale-[1.03]',
                )}
              >
                {royaltyAccessSaving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : isRoyaltyAccessActive ? (
                  <span className="relative flex size-2.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                    <span className="relative inline-flex size-2.5 rounded-full bg-white" />
                  </span>
                ) : (
                  <Sparkles className="size-4 transition-transform duration-300 group-hover:rotate-12 group-hover:scale-110" />
                )}
                <span>
                  {isRoyaltyAccessActive
                    ? 'Royalty Dashboard Access Active'
                    : 'Grant Royalty Portal Access'}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-[#475569]">
              <span className="tabular-nums">
                Pending: <strong className="text-[#0F172A]">{money(royaltySummary.pendingAmount)}</strong>
              </span>
              <span className="tabular-nums">
                Paid: <strong className="text-[#0F172A]">{money(royaltySummary.paidAmount)}</strong>
              </span>
              {onOpenRoyalties && (
                <Button
                  size="sm"
                  variant="secondary"
                  leadingIcon={<Wallet className="size-3.5" />}
                  trailingIcon={<ArrowUpRight className="size-3.5" />}
                  onClick={() => onOpenRoyalties(author.id)}
                >
                  Royalty Ledger
                </Button>
              )}
            </div>
          </div>

          {bankError && <p className="text-xs font-semibold text-[#B42318]" role="alert">{bankError}</p>}
          {bankMessage && <p className="text-xs font-semibold text-[#166534]" role="status">{bankMessage}</p>}
        </div>
      </section>

      {/* ==================================================================== */}
      {/* SECTION 3 (BOTTOM): MAIN WEBSITE PROFILE ("OUR AUTHORS")             */}
      {/* ==================================================================== */}
      <section
        aria-labelledby="author-our-authors-heading"
        className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <Globe className="size-4" />
            </span>
            <h2 id="author-our-authors-heading" className="text-sm font-semibold text-[#0F172A]">
              3. Main Website Profile (Our Authors)
            </h2>
            <InfoTip text="Publishes public-safe author details (Name, Photo, Biography, Category, Role, Social Links) to the Main Website. Private bank, PAN, and contact details are never exposed. Works for both live and test authors." />
          </div>

          <PillBadge
            tone={isWebsiteLive ? 'green' : 'slate'}
            label={isWebsiteLive ? 'Live on Main Website' : 'Offline'}
          />
        </div>

        <div className="p-5 space-y-5">
          {/* Biography Display & Quick Edit */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                Public Biography
              </span>
              {!editingBio && (
                <button
                  type="button"
                  onClick={() => {
                    setBioDraft(author.bio ?? '');
                    setEditingBio(true);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0A2A66] hover:underline"
                >
                  <Pencil className="size-3" /> Edit Bio
                </button>
              )}
            </div>

            {editingBio ? (
              <form onSubmit={(e) => void handleSaveBio(e)} className="space-y-2.5">
                <textarea
                  rows={4}
                  maxLength={4000}
                  value={bioDraft}
                  onChange={(e) => setBioDraft(e.target.value)}
                  placeholder="Enter public author biography…"
                  className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditingBio(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" variant="primary" loading={savingBio}>
                    Save Bio
                  </Button>
                </div>
              </form>
            ) : (
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#0F172A]">
                {author.bio?.trim() || (
                  <span className="text-[#94A3B8]">No biography added yet.</span>
                )}
              </p>
            )}
          </div>

          {socialEntries.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {socialEntries.map(([label, href]) => (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1 text-xs font-medium text-[#0A2A66] hover:bg-[#EEF3FB]"
                >
                  <Globe className="size-3" />
                  {label}
                </a>
              ))}
            </div>
          )}

          {/* Public Metadata Inputs */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <Select
              label="Category"
              value={pubCategory}
              onValueChange={setPubCategory}
              options={BOOK_GENRE_CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
            <Input
              label="Role / Tagline"
              maxLength={100}
              value={pubRole}
              onChange={(e) => setPubRole(e.target.value)}
              placeholder="e.g. Novelist & Poet"
            />
            <Input
              label="Display Order"
              type="number"
              min={1}
              max={9999}
              value={pubDisplayOrder}
              onChange={(e) => setPubDisplayOrder(e.target.value)}
            />
          </div>

          {/* Interactive Animated "Make Live on Main Website" Row (Works for ALL authors including test authors) */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF2F6] pt-4">
            <button
              type="button"
              disabled={pubSaving}
              onClick={() => void handleSavePublicVisibility(!isWebsiteLive)}
              className={cn(
                'group relative inline-flex min-h-11 items-center gap-2.5 overflow-hidden rounded-xl px-5 py-2.5 text-sm font-semibold transition-all duration-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] disabled:opacity-60',
                isWebsiteLive
                  ? 'border border-[#34D399] bg-gradient-to-r from-[#059669] to-[#10B981] text-white shadow-[0_8px_22px_-6px_rgba(16,185,129,0.6)] hover:brightness-105'
                  : 'bg-gradient-to-r from-[#0A2A66] to-[#1E40AF] text-white shadow-[0_8px_20px_-6px_rgba(10,42,102,0.5)] hover:scale-[1.02] active:scale-[0.99]',
                livePulse && 'ring-4 ring-[#34D399]/50 scale-[1.03]',
              )}
            >
              {pubSaving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : isWebsiteLive ? (
                <span className="relative flex size-3">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-80" />
                  <span className="relative inline-flex size-3 rounded-full bg-white" />
                </span>
              ) : (
                <Radio className="size-4 transition-transform duration-300 group-hover:scale-110" />
              )}
              <span>
                {isWebsiteLive ? 'Live on Main Website (Click to Hide)' : 'Make Live on Main Website'}
              </span>
            </button>

            {isWebsiteLive && (
              <Button
                size="sm"
                variant="secondary"
                loading={pubSaving}
                onClick={() => void handleSavePublicVisibility(true)}
              >
                Update Display Settings
              </Button>
            )}
          </div>

          {pubError && <p className="text-xs font-semibold text-[#B42318]" role="alert">{pubError}</p>}
          {pubMessage && <p className="text-xs font-semibold text-[#166534]" role="status">{pubMessage}</p>}
        </div>
      </section>

      {/* Optional Portal Invitation / Account Controls */}
      {!previewMode && commercial && onCommercialChange && (
        <Disclosure
          open={recoveryOpen}
          onOpenChange={setRecoveryOpen}
          className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white"
        >
          <DisclosureTrigger>
            <button
              type="button"
              className="flex min-h-12 w-full items-center justify-between gap-3 px-5 py-3 text-left text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC]"
            >
              <span className="inline-flex items-center gap-2">
                <ShieldAlert className="size-4" />
                <span>Portal Sign-In &amp; Invitation Controls</span>
              </span>
              <span>{recoveryOpen ? 'Hide' : 'Open'}</span>
            </button>
          </DisclosureTrigger>
          <DisclosureContent>
            <div className="border-t border-[#EEF2F6] p-5">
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
    </div>
  );
}
