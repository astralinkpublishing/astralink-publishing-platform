import {doc, serverTimestamp, setDoc, updateDoc} from 'firebase/firestore';
import type {UpdateData, DocumentData} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { Author } from '../features/authors/crmModel';
import type { Project, ProjectState } from '../features/projects/projectModel';
import type { AgreementState, DemoAgreement } from '../features/agreements/agreementModel';
import type { OpsState } from '../features/books/distributionModel';
import type { RoyaltyState, Statement } from '../features/royalties/royaltyModel';
import type { SupportState, Ticket } from '../features/support/supportModel';
import { ConnectedAuthorPortalAdapter } from '../backend/repositories.ts';

import {publishingApiUrl} from '../backend/publishingOperations';

export interface AuthorPortalSnapshot {
  author: Author;
  projects: ProjectState;
  agreements: AgreementState;
  ops: OpsState;
  royalties: RoyaltyState;
  support: SupportState;
}

function clampString(value: unknown, maxLen: number): string {
  const s = typeof value === 'string' ? value : '';
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function clampArray<T>(value: T[] | undefined, maxLen: number): T[] {
  if (!Array.isArray(value)) return [];
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

export function hydrateCanonicalAuthor(
  profile: Record<string, unknown>,
  fallback?: Partial<Author>,
): Author {
  const bankVerification =
    profile.bankVerification && typeof profile.bankVerification === 'object'
      ? (profile.bankVerification as Record<string, unknown>)
      : null;
  const bankDetails =
    profile.bankDetails && typeof profile.bankDetails === 'object'
      ? (profile.bankDetails as Author['bankDetails'])
      : fallback?.bankDetails;
  return {
    ...fallback,
    id: String(profile.id ?? fallback?.id ?? ''),
    name: String(profile.name ?? fallback?.name ?? ''),
    title:
      (typeof profile.title === 'string' ? profile.title : undefined) ?? fallback?.title ?? '',
    status: 'Demo author',
    portalEmail:
      (typeof profile.portalEmail === 'string' && profile.portalEmail) ||
      (typeof profile.email === 'string' && profile.email) ||
      fallback?.portalEmail,
    penName:
      (typeof profile.penName === 'string' && profile.penName) || fallback?.penName,
    mobileNumber:
      (typeof profile.mobileNumber === 'string' && profile.mobileNumber) ||
      (typeof profile.phone === 'string' && profile.phone) ||
      fallback?.mobileNumber,
    whatsappNumber:
      (typeof profile.whatsappNumber === 'string' && profile.whatsappNumber) ||
      fallback?.whatsappNumber,
    address: (typeof profile.address === 'string' && profile.address) || fallback?.address,
    addressLine:
      (typeof profile.addressLine === 'string' && profile.addressLine) || fallback?.addressLine,
    city: (typeof profile.city === 'string' && profile.city) || fallback?.city,
    district: (typeof profile.district === 'string' && profile.district) || fallback?.district,
    state: (typeof profile.state === 'string' && profile.state) || fallback?.state,
    pinCode: (typeof profile.pinCode === 'string' && profile.pinCode) || fallback?.pinCode,
    location:
      (typeof profile.location === 'string' && profile.location) || fallback?.location,
    panNumber:
      (typeof profile.panNumber === 'string' && profile.panNumber) || fallback?.panNumber,
    socialLinks:
      profile.socialLinks && typeof profile.socialLinks === 'object'
        ? (profile.socialLinks as Author['socialLinks'])
        : fallback?.socialLinks,
    category:
      (typeof profile.category === 'string' && profile.category) || fallback?.category,
    role: (typeof profile.role === 'string' && profile.role) || fallback?.role,
    displayOrder:
      typeof profile.displayOrder === 'number'
        ? profile.displayOrder
        : fallback?.displayOrder,
    showOnOurAuthors:
      typeof profile.showOnOurAuthors === 'boolean'
        ? profile.showOnOurAuthors
        : fallback?.showOnOurAuthors,
    royaltyPortalAccess:
      typeof profile.royaltyPortalAccess === 'boolean'
        ? profile.royaltyPortalAccess
        : fallback?.royaltyPortalAccess,
    royaltyPortalGrantedAt:
      (typeof profile.royaltyPortalGrantedAt === 'string' && profile.royaltyPortalGrantedAt) ||
      fallback?.royaltyPortalGrantedAt,
    publishedBooksCount:
      typeof profile.publishedBooksCount === 'number'
        ? profile.publishedBooksCount
        : fallback?.publishedBooksCount,
    bio: (typeof profile.bio === 'string' && profile.bio) || fallback?.bio,
    photo: (typeof profile.photo === 'string' && profile.photo) || fallback?.photo,
    plan: (typeof profile.planName === 'string' && profile.planName) || fallback?.plan,
    bankDetails,
    bankVerificationStatus:
      (bankVerification?.status as Author['bankVerificationStatus']) ??
      (typeof profile.bankVerificationStatus === 'string'
        ? (profile.bankVerificationStatus as Author['bankVerificationStatus'])
        : undefined) ??
      fallback?.bankVerificationStatus,
    bankVerifiedAt:
      (typeof bankVerification?.verifiedAt === 'string' && bankVerification.verifiedAt) ||
      fallback?.bankVerifiedAt,
    bankVerifiedBy:
      (typeof bankVerification?.verifiedBy === 'string' && bankVerification.verifiedBy) ||
      fallback?.bankVerifiedBy,
    profileUnlocked:
      typeof profile.profileUnlocked === 'boolean'
        ? profile.profileUnlocked
        : fallback?.profileUnlocked,
    profileUnlockedAt:
      (typeof profile.profileUnlockedAt === 'string' && profile.profileUnlockedAt) ||
      fallback?.profileUnlockedAt,
    profileUnlockedByAgreementId:
      (typeof profile.profileUnlockedByAgreementId === 'string' &&
        profile.profileUnlockedByAgreementId) ||
      fallback?.profileUnlockedByAgreementId,
    executedAgreementIds: Array.isArray(profile.executedAgreementIds)
      ? (profile.executedAgreementIds as string[])
      : fallback?.executedAgreementIds,
    profileCompletedAt:
      (typeof profile.profileCompletedAt === 'string' && profile.profileCompletedAt) ||
      fallback?.profileCompletedAt,
    profileUpdatedAt:
      (typeof profile.profileUpdatedAt === 'string' && profile.profileUpdatedAt) ||
      fallback?.profileUpdatedAt,
  };
}

export async function loadAuthorPortalAccessState(
  getBearerToken: () => Promise<string | null>,
): Promise<{ author: Author | null; accountProfile: Author | null; workspaceActivated: boolean }> {
  const apiBaseUrl = publishingApiUrl();
  if (!apiBaseUrl) {
    return { author: null, accountProfile: null, workspaceActivated: false };
  }
  const adapter = new ConnectedAuthorPortalAdapter({ apiBaseUrl, getBearerToken });
  try {
    const profile = await adapter.getProfile();
    const hydrated = hydrateCanonicalAuthor(profile as Record<string, unknown>);
    let workspaceActivated = profile.workspaceActivated === true;
    if (profile.workspaceActivated === undefined) {
      // Compatibility fallback for older servers that do not return workspaceActivated yet.
      try {
        const token = await getBearerToken();
        if (token) {
          const res = await fetch(`${apiBaseUrl.replace(/\/+$/, '')}/api/v1/author-portal/profile?view=access`, {
            headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
            credentials: 'omit',
            cache: 'no-store',
          });
          workspaceActivated = res.ok;
        }
      } catch {
        workspaceActivated = false;
      }
    }
    return {
      author: workspaceActivated ? hydrated : null,
      accountProfile: hydrated,
      workspaceActivated,
    };
  } catch (error) {
    if (error && typeof error === 'object' && 'status' in error && error.status === 403) {
      return { author: null, accountProfile: null, workspaceActivated: false };
    }
    throw error;
  }
}

export async function loadAuthorProfileByUid(getBearerToken: () => Promise<string | null>): Promise<Author | null> {
  const access = await loadAuthorPortalAccessState(getBearerToken);
  return access.author;
}

export async function updateAuthorProfileViaApi(
  patch: Record<string, unknown>,
  getBearerToken: () => Promise<string | null>,
  fallbackAuthor?: Author,
): Promise<{ author: Author; bankVerificationInvalidated: boolean }> {
  const apiBaseUrl = publishingApiUrl();
  if (!apiBaseUrl) {
    throw new Error('Publishing API is not configured for live profile synchronization.');
  }
  const adapter = new ConnectedAuthorPortalAdapter({ apiBaseUrl, getBearerToken });
  const result = await adapter.updateProfile(patch);
  return {
    author: hydrateCanonicalAuthor(result.author as Record<string, unknown>, fallbackAuthor),
    bankVerificationInvalidated: Boolean(result.bankVerificationInvalidated),
  };
}

export async function loadAuthorPortalWorkspaceByUid(options: {
  author: Author;
  getBearerToken: () => Promise<string | null>;
}): Promise<AuthorPortalSnapshot> {
  const adapter = new ConnectedAuthorPortalAdapter({apiBaseUrl:publishingApiUrl(),getBearerToken:options.getBearerToken});
  const payload = await adapter.getWorkspace();

  const mergedAuthor = hydrateCanonicalAuthor(
    { ...(payload.author as Record<string, unknown>), id: payload.authorId },
    options.author,
  );

  return {
    author: mergedAuthor,
    projects: payload.projects as unknown as ProjectState,
    agreements: payload.agreements as unknown as AgreementState,
    ops: { runs: [], included: [], shipments: [], catalogue: [] },
    royalties: { statements: payload.royalties as unknown as Statement[], events: [] },
    support: payload.supportTickets as unknown as SupportState,
  };
}

/**
 * Tier 2 Author write: Confirm draft agreement terms (draft_link_created -> submitted_by_author)
 * or re-submit edited author details under Author Anti-Tamper unlock before Publisher approval.
 */
export async function authorConfirmAgreementInFirestore(
  agreement: DemoAgreement,
  uid: string,
): Promise<void> {
  const path = `agreements/${agreement.id}`;
  const payload: UpdateData<DocumentData> = {
    status: agreement.status,
    events: clampArray(agreement.events, 100),
    updatedAt: serverTimestamp(),
    updatedByUid: uid,
  };
  if (agreement.authorDetails) {
    payload.authorDetails = {
      fullName: clampString(agreement.authorDetails.fullName, 120),
      ...(agreement.authorDetails.penName
        ? { penName: clampString(agreement.authorDetails.penName, 100) }
        : {}),
      ...(agreement.authorDetails.phone
        ? { phone: clampString(agreement.authorDetails.phone, 30) }
        : {}),
      ...(agreement.authorDetails.address
        ? { address: clampString(agreement.authorDetails.address, 300) }
        : {}),
      ...(agreement.authorDetails.language
        ? { language: clampString(agreement.authorDetails.language, 60) }
        : {}),
      ...(agreement.authorDetails.genre
        ? { genre: clampString(agreement.authorDetails.genre, 60) }
        : {}),
      ...(agreement.authorDetails.selectedPlan
        ? { selectedPlan: clampString(agreement.authorDetails.selectedPlan, 60) }
        : {}),
    };
  }
  if (agreement.authorSuggestedPoints !== undefined) {
    payload.authorSuggestedPoints = clampString(agreement.authorSuggestedPoints, 1500);
  }
  if (agreement.editAudit) {
    payload.editAudit = {
      reason: clampString(agreement.editAudit.reason, 400),
      unlockedAt: clampString(agreement.editAudit.unlockedAt, 40),
      unlockedBy: agreement.editAudit.unlockedBy,
    };
  }
  try {
    await updateDoc(doc(db, 'agreements', agreement.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/** Legacy direct execution is intentionally unavailable in connected mode. */
export async function authorExecuteAgreementInFirestore(_agreement: DemoAgreement, _uid: string): Promise<void> {
  throw new Error('Verified server signing is required.');
}

/**
 * Tier 2 Author write: Submit proof approval or change request on an active project.
 */
export async function authorSubmitProofDecisionInFirestore(
  project: Project,
  uid: string,
): Promise<void> {
  const path = `projects/${project.id}`;
  try {
    await updateDoc(doc(db, 'projects', project.id), {
      proofs: clampArray(project.proofs, 100),
      events: clampArray(project.events, 200),
      updatedAt: serverTimestamp(),
      updatedByUid: uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Tier 2 Author write: Create a new author support ticket.
 */
export async function authorCreateSupportTicketInFirestore(
  ticket: Ticket,
  authorEmail: string,
  uid: string,
): Promise<void> {
  const path = `support_tickets/${ticket.id}`;
  try {
    await setDoc(doc(db, 'support_tickets', ticket.id), {
      id: clampString(ticket.id, 64),
      authorId: clampString(ticket.authorId, 64),
      authorEmail: clampString(authorEmail.trim().toLowerCase(), 254),
      projectId: ticket.projectId ? clampString(ticket.projectId, 64) : null,
      subject: clampString(ticket.subject, 180),
      category: ticket.category,
      priority: ticket.priority,
      state: 'open',
      source: 'portal_demo',
      ticketCreatedAt: clampString(ticket.createdAt, 40),
      ticketUpdatedAt: clampString(ticket.updatedAt, 40),
      revision: ticket.revision,
      messages: clampArray(ticket.messages, 200),
      events: clampArray(ticket.events, 200),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Tier 2 Author write: Reply to an existing open/in-progress/awaiting-author ticket.
 */
export async function authorReplySupportTicketInFirestore(
  ticket: Ticket,
  uid: string,
): Promise<void> {
  const path = `support_tickets/${ticket.id}`;
  try {
    await updateDoc(doc(db, 'support_tickets', ticket.id), {
      state: ticket.state,
      ticketUpdatedAt: clampString(ticket.updatedAt, 40),
      revision: ticket.revision,
      messages: clampArray(ticket.messages, 200),
      events: clampArray(ticket.events, 200),
      updatedAt: serverTimestamp(),
      updatedByUid: uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
