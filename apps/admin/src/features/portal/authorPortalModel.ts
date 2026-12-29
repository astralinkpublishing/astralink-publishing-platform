import type { Author } from '../authors/crmModel.ts';
import {
  currentAgreement,
  invitationActive,
  invitationDaysRemaining,
} from '../agreements/agreementModel.ts';
import type { AgreementState, DemoAgreement } from '../agreements/agreementModel.ts';
import { authorFulfillment } from '../books/distributionModel.ts';
import type { OpsState } from '../books/distributionModel.ts';
import {
  currentProofs,
  fileKinds,
  formats,
  pendingProofs,
} from '../projects/projectModel.ts';
import type { Project, ProjectState, Proof, Version } from '../projects/projectModel.ts';
import {
  publishingJourney,
  resolveStepStatus,
  workflowProgress,
} from '../projects/publishingJourney.ts';
import type { JourneyStepStatus } from '../projects/publishingJourney.ts';
import { authorRoyaltyView } from '../royalties/royaltyModel.ts';
import type { RoyaltyState } from '../royalties/royaltyModel.ts';
import { authorSupportView } from '../support/supportModel.ts';
import type { SupportState } from '../support/supportModel.ts';

export type AuthorNextActionKind =
  | 'review_agreement'
  | 'sign_agreement'
  | 'review_proof'
  | 'revisions_in_progress'
  | 'upload_manuscript'
  | 'confirm_delivery'
  | 'view_earnings'
  | 'all_caught_up';

export type AuthorNextAction = {
  kind: AuthorNextActionKind;
  title: string;
  description: string;
  ctaLabel: string;
  targetTab: 'home' | 'books' | 'earnings' | 'support';
  targetSection?: 'journey' | 'agreements' | 'proofs' | 'files';
  tone: 'info' | 'warning' | 'success';
  unavailableActionNote?: string;
};

export type AuthorFriendlyStep = {
  id: string;
  label: string;
  status: JourneyStepStatus;
  statusLabel: string;
  note?: string;
};

export type AuthorFriendlyMilestone = {
  id: string;
  title: string;
  status: JourneyStepStatus;
  completedCount: number;
  requiredCount: number;
  steps: AuthorFriendlyStep[];
};

export type AuthorProofItem = {
  versionId: string;
  editionLabel: string;
  kindLabel: string;
  fileName: string;
  versionNumber: number;
  state: Proof['state'];
  humanStateLabel: string;
  canRespond: boolean;
};

export type AuthorEarningsRow = {
  id: string;
  projectId: string;
  bookTitle: string;
  period: string;
  channel: string;
  units: number;
  amount: number;
  status: 'Pending' | 'Processing' | 'Paid';
  paperbackQty?: number;
  paperbackRate?: number;
  ebookQty?: number;
  ebookRate?: number;
  plan?: string;
  royaltyRateLabel?: string;
  contractualRoyaltyTerms?: string;
  editionLabel?: string;
  isbn?: string;
  publishedAt?: string;
  paymentDate?: string;
  utrReference?: string;
};

export type AuthorFulfillmentItem = {
  bookTitle: string;
  quantity: number;
  dispatched: number;
  delivered: number;
  shipments: Array<{
    quantity: number;
    statusLabel: string;
    courier: string;
    tracking: string;
  }>;
};

export type AuthorSupportConversation = {
  id: string;
  subject: string;
  category: string;
  state: string;
  updatedAt: string;
  canReply: boolean;
  messages: Array<{
    id: string;
    from: 'You' | 'Astralink Publishing';
    text: string;
    at: string;
  }>;
};

export type ScopedAuthorPortalData = {
  books: Project[];
  activeBook: Project | null;
  activeAgreement: DemoAgreement | null;
  allAuthorAgreements: Array<{ project: Project; agreement: DemoAgreement }>;
  progressPercent: number;
  currentMilestoneLabel: string;
  milestones: AuthorFriendlyMilestone[];
  nextAction: AuthorNextAction;
  activeBookProofs: AuthorProofItem[];
  activeBookFiles: Array<{
    kindLabel: string;
    name: string;
    versionNumber: number;
    recordedDate: string;
    isFinalManuscript: boolean;
  }>;
  activeBookEditions: Array<{
    formatLabel: string;
    language: string;
    isbnLabel: string;
  }>;
  fulfillment: AuthorFulfillmentItem[];
  earnings: {
    totalUnits: number;
    totalEarned: number;
    paidTotal: number;
    pendingTotal: number;
    activeBookStatements: AuthorEarningsRow[];
    allStatements: AuthorEarningsRow[];
  };
  supportConversations: AuthorSupportConversation[];
  openSupportCount: number;
  pendingActionsCount: number;
};

const humanStepStatusLabels: Record<JourneyStepStatus, string> = {
  completed: 'Done',
  current: 'In progress',
  blocked: 'Needs attention',
  not_applicable: 'Not needed',
  upcoming: 'Up next',
};

function humanizeMilestoneTitle(rawId: string, rawLabel: string): string {
  if (rawId === 'contract') return 'Publishing agreement';
  if (rawId === 'manuscript') return 'Manuscript & editing';
  if (rawId === 'editions') return 'Book formats';
  if (rawId === 'copies') return 'Your author copies';
  if (rawLabel.startsWith('Paperback') || rawLabel.startsWith('Hardcover') || rawLabel.startsWith('Ebook')) {
    return `${rawLabel} · Design & publication`;
  }
  return rawLabel;
}

function humanizeStepLabel(stepId: string, rawLabel: string): string {
  if (stepId === 'contract-draft') return 'Publishing agreement prepared';
  if (stepId === 'contract-executed') return 'Publishing agreement signed';
  if (stepId === 'contract-scope') return 'Publishing package confirmed';
  if (stepId === 'contract-payment') return 'Publishing payment confirmation';
  if (stepId === 'manuscript-received') return 'Manuscript received';
  if (stepId === 'manuscript-final') return 'Final manuscript confirmed';
  if (stepId.startsWith('manuscript-')) return 'Editorial & proofreading';
  if (stepId.endsWith('-front_cover-file')) return 'Book cover prepared';
  if (stepId.endsWith('-front_cover-proof')) return 'Cover review & approval';
  if (stepId.endsWith('-print_cover-file')) return 'Print cover layout prepared';
  if (stepId.endsWith('-print_cover-proof')) return 'Print cover review & approval';
  if (stepId.endsWith('-interior-file')) return 'Interior pages formatted';
  if (stepId.endsWith('-interior-proof')) return 'Interior proof review & approval';
  if (stepId.endsWith('-ebook_asset-file')) return 'eBook file prepared';
  if (stepId.endsWith('-ebook_asset-proof')) return 'eBook proof review & approval';
  if (stepId.endsWith('-isbn')) return 'ISBN registration';
  if (stepId.endsWith('-print')) return 'Printing quality check';
  if (stepId.endsWith('-delivery')) return 'Author copies delivered';
  if (stepId.endsWith('-distribution')) return 'Printing and publication';
  if (stepId.endsWith('-physical-na')) return 'Physical printing (not needed for eBook)';
  if (stepId === 'copy-entitlements') return 'Complimentary copies allocated';
  return rawLabel;
}

function humanizeShipmentState(state: string): string {
  if (state === 'packed') return 'Packed for dispatch';
  if (state === 'shipped') return 'Dispatched';
  if (state === 'in_transit') return 'In transit';
  if (state === 'delivered') return 'Delivered';
  return 'In progress';
}

function humanizeProofState(state: Proof['state']): string {
  if (state === 'approved_demo') return 'Approved';
  if (state === 'changes_requested') return 'Revisions requested';
  return 'Ready for your review';
}

/**
 * Strictly scopes all Author Portal data to the authenticated/selected `author.id`,
 * translates technical PPMS states into calm human language, and hides internal IDs,
 * staff notes, review codes, and private operational tasks.
 */
export function scopeAuthorPortalData(input: {
  author: Author;
  projects: ProjectState;
  agreements: AgreementState;
  ops: OpsState;
  royalties: RoyaltyState;
  support: SupportState;
  selectedProjectId?: string;
  demo: boolean;
  atNow: string;
}): ScopedAuthorPortalData {
  const { author, projects, agreements, ops, royalties, support, selectedProjectId, demo, atNow } =
    input;

  // 1. Strict author ownership boundary: Author A can NEVER see Author B records
  const books = projects.filter((p) => p.authorId === author.id);
  const activeBook =
    (selectedProjectId ? books.find((p) => p.id === selectedProjectId) : undefined) ??
    books[0] ??
    null;

  const authorOnlyAgreements = agreements.filter((a) => a.authorId === author.id);
  const allAuthorAgreements = books
    .map((project) => ({
      project,
      agreement: currentAgreement(authorOnlyAgreements, project.id),
    }))
    .filter((entry): entry is { project: Project; agreement: DemoAgreement } =>
      Boolean(entry.agreement),
    );

  const activeAgreement = activeBook
    ? allAuthorAgreements.find((entry) => entry.project.id === activeBook.id)?.agreement ?? null
    : null;

  // 2. Earnings (Royalties) — strictly via authorRoyaltyView + owned books
  const allStatements: AuthorEarningsRow[] = books.flatMap((book) => {
    const safeRows = authorRoyaltyView(royalties, author.id, book.id);
    return safeRows.filter(safe => demo || royalties.statements.some(row =>
      row.id === safe.id && row.authorId === author.id && row.projectId === book.id && row.publishedToAuthor === true
    )).map((safe) => {
      // Only attach author-visible format counts, rates & paid UTR from matching owned record
      const ownedRaw = royalties.statements.find(
        (s) =>
          s.id === safe.id &&
          s.authorId === author.id &&
          s.projectId === book.id &&
          s.publishedToAuthor !== false,
      );
      const lastPaidEvent =
        safe.status === 'Paid'
          ? [...royalties.events]
              .reverse()
              .find((e) => e.statementId === safe.id && e.action === 'settled')
          : undefined;
      return {
        id: safe.id,
        projectId: book.id,
        bookTitle: safe.title || book.title,
        period: safe.period,
        channel: safe.channel,
        units: safe.units,
        amount: safe.amount,
        status: safe.status,
        paperbackQty: ownedRaw?.paperbackQty,
        paperbackRate: ownedRaw?.paperbackRate,
        ebookQty: ownedRaw?.ebookQty,
        ebookRate: ownedRaw?.ebookRate,
        plan: ownedRaw?.plan,
        royaltyRateLabel: ownedRaw?.royaltyRateLabel,
        contractualRoyaltyTerms: ownedRaw?.contractualRoyaltyTerms,
        editionLabel: ownedRaw?.editionLabel,
        isbn: ownedRaw?.isbn,
        publishedAt: ownedRaw?.publishedAt,
        paymentDate:
          safe.status === 'Paid'
            ? ownedRaw?.paymentDate ?? lastPaidEvent?.paymentDate ?? lastPaidEvent?.at.slice(0, 10)
            : undefined,
        utrReference:
          safe.status === 'Paid' ? ownedRaw?.utrReference ?? lastPaidEvent?.reference : undefined,
      };
    });
  });

  const activeBookStatements = activeBook
    ? allStatements.filter((s) => s.projectId === activeBook.id)
    : [];

  const totalUnits = allStatements.reduce((sum, s) => sum + s.units, 0);
  const totalEarned = allStatements.reduce((sum, s) => sum + s.amount, 0);
  const paidTotal = allStatements
    .filter((s) => s.status === 'Paid')
    .reduce((sum, s) => sum + s.amount, 0);
  const pendingTotal = allStatements
    .filter((s) => s.status !== 'Paid')
    .reduce((sum, s) => sum + s.amount, 0);

  // 3. Support — strictly via authorSupportView (private internal staff notes excluded!)
  const safeSupport = authorSupportView(support, author.id);
  const supportConversations: AuthorSupportConversation[] = safeSupport.map((t) => ({
    id: t.id,
    subject: t.subject,
    category: t.category,
    state: t.state,
    updatedAt: t.updatedAt,
    canReply: demo ? (t.state === 'open' || t.state === 'in_progress' || t.state === 'awaiting_author') : t.state !== 'closed',
    messages: t.messages.map((m) => ({
      id: m.id,
      from: m.from === 'Author' ? 'You' : 'Astralink Publishing',
      text: m.text,
      at: m.at,
    })),
  }));
  const openSupportCount = supportConversations.filter(
    (t) => t.state !== 'resolved' && t.state !== 'closed',
  ).length;

  // 4. Author copies & delivery — strictly owned books
  const fulfillment: AuthorFulfillmentItem[] = (activeBook ? [activeBook] : books).flatMap((book) =>
    authorFulfillment(ops, { invoices: [], entries: [] }, book, author.id).map((order) => ({
      bookTitle: book.title,
      quantity: order.quantity,
      dispatched: order.dispatched,
      delivered: order.delivered,
      shipments: order.shipments.map((s) => ({
        quantity: s.quantity,
        statusLabel: humanizeShipmentState(s.state),
        courier: s.courier || 'Courier pending',
        tracking: s.tracking || '',
      })),
    })),
  );

  // 5. No-book state
  if (!activeBook) {
    return {
      books: [],
      activeBook: null,
      activeAgreement: null,
      allAuthorAgreements: [],
      progressPercent: 0,
      currentMilestoneLabel: 'Getting started',
      milestones: [],
      nextAction: {
        kind: 'all_caught_up',
        title: 'Author account active',
        description:
          'Once your book project is set up by your publishing coordinator, your agreement, milestones, proofs, and earnings will appear here.',
        ctaLabel: 'Message publishing team',
        targetTab: 'support',
        tone: 'info',
      },
      activeBookProofs: [],
      activeBookFiles: [],
      activeBookEditions: [],
      fulfillment: [],
      earnings: {
        totalUnits,
        totalEarned,
        paidTotal,
        pendingTotal,
        activeBookStatements: [],
        allStatements,
      },
      supportConversations,
      openSupportCount,
      pendingActionsCount: 0,
    };
  }

  // 6. Human-friendly Publishing Journey (evidence-derived, zero internal IDs or staff codes)
  const rawMilestones = publishingJourney(activeBook, authorOnlyAgreements, ops, demo);
  const progress = workflowProgress(rawMilestones.flatMap((m) => m.steps));

  const milestones: AuthorFriendlyMilestone[] = rawMilestones.map((m) => {
    const mProg = workflowProgress(m.steps);
    const status: JourneyStepStatus =
      mProg.total === 0
        ? 'not_applicable'
        : mProg.blocked > 0
          ? 'blocked'
          : mProg.completed === mProg.total
            ? 'completed'
            : mProg.current > 0
              ? 'current'
              : 'upcoming';

    return {
      id: m.id,
      title: humanizeMilestoneTitle(m.id, m.label),
      status,
      completedCount: mProg.completed,
      requiredCount: mProg.total,
      steps: m.steps.map((step) => {
        const st = resolveStepStatus(step);
        return {
          id: step.id,
          label: humanizeStepLabel(step.id, step.label),
          status: st,
          statusLabel: humanStepStatusLabels[st],
          note:
            st === 'not_applicable'
              ? 'Not needed for this edition'
              : st === 'blocked' && step.id === 'contract-payment'
                ? 'Awaiting payment confirmation from Astralink'
                : st === 'blocked' && step.id.endsWith('-proof')
                  ? 'Updated file ready for fresh review'
                  : undefined,
        };
      }),
    };
  });

  const activeMilestone =
    milestones.find((m) => m.status === 'blocked' || m.status === 'current' || m.status === 'upcoming') ??
    milestones.at(-1);

  const currentMilestoneLabel = activeBook.manualPublication ? 'Published' : activeBook.publishedDemo
    ? 'Printing and publication'
    : activeMilestone?.title ?? 'Publishing journey';

  // 7. Active book proofs (human labels, no internal edition/version IDs)
  const activeBookProofs: AuthorProofItem[] = currentProofs(activeBook).map((proof) => {
    const version = activeBook.versions.find((v) => v.id === proof.versionId);
    const edition = activeBook.editions.find((e) => e.id === proof.editionId);
    const editionLabel = edition
      ? `${formats[edition.format]} (${edition.language})`
      : 'Book edition';
    const kindLabel = version ? fileKinds[version.kind] : 'Design proof';
    const canRespond =
      proof.state === 'pending' && activeBook.state === 'active' && !activeBook.publishedDemo;

    return {
      versionId: proof.versionId,
      editionLabel,
      kindLabel,
      fileName: version?.name ?? 'Proof file',
      versionNumber: version?.number ?? 1,
      state: proof.state,
      humanStateLabel: humanizeProofState(proof.state),
      canRespond,
    };
  });

  const activeBookFiles = [...activeBook.versions].reverse().map((v: Version) => ({
    kindLabel: fileKinds[v.kind],
    name: v.name,
    versionNumber: v.number,
    recordedDate: new Date(v.at).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }),
    isFinalManuscript: activeBook.finalManuscriptId === v.id,
  }));

  const activeBookEditions = activeBook.editions.map((ed) => ({
    formatLabel: formats[ed.format],
    language: ed.language,
    isbnLabel:
      ed.isbnStatus === 'reviewed_demo'
        ? demo
          ? 'ISBN verified'
          : 'ISBN under review'
        : 'ISBN pending',
  }));

  // 8. Derive ONE clear human next action for the active book
  const pendingProofsForBook = activeBookProofs.filter((p) => p.canRespond);
  const revisionProofForBook = activeBookProofs.find((p) => p.state === 'changes_requested');
  const hasManuscript = activeBook.versions.some((v) => v.kind === 'manuscript');

  let nextAction: AuthorNextAction;

  if (
    activeAgreement &&
    invitationActive(activeAgreement, atNow) &&
    activeAgreement.status === 'draft_link_created'
  ) {
    const daysLeft = invitationDaysRemaining(activeAgreement, atNow);
    nextAction = {
      kind: 'review_agreement',
      title: 'Review your publishing agreement',
      description: `Confirm your author details and book terms (${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining in your review window).`,
      ctaLabel: 'Review agreement',
      targetTab: 'books',
      targetSection: 'agreements',
      tone: 'warning',
    };
  } else if (
    activeAgreement &&
    invitationActive(activeAgreement, atNow) &&
    activeAgreement.status === 'approved_by_admin'
  ) {
    const daysLeft = invitationDaysRemaining(activeAgreement, atNow);
    nextAction = {
      kind: 'sign_agreement',
      title: 'Sign your publishing agreement',
      description: `Astralink has approved and counter-signed your agreement. Complete your digital signature (${daysLeft} day${daysLeft === 1 ? '' : 's'} left).`,
      ctaLabel: 'Sign agreement',
      targetTab: 'books',
      targetSection: 'agreements',
      tone: 'warning',
    };
  } else if (pendingProofsForBook.length > 0) {
    const first = pendingProofsForBook[0];
    const isCover = first.kindLabel.toLowerCase().includes('cover');
    nextAction = {
      kind: 'review_proof',
      title: isCover ? 'Cover ready for review' : `${first.kindLabel} ready for review`,
      description: `Review ${first.fileName} (${first.editionLabel}) and approve or request revisions.`,
      ctaLabel: 'Review proof',
      targetTab: 'books',
      targetSection: 'proofs',
      tone: 'warning',
    };
  } else if (revisionProofForBook) {
    nextAction = {
      kind: 'revisions_in_progress',
      title: 'Design team is updating your proof',
      description: `We received your revision request for ${revisionProofForBook.kindLabel.toLowerCase()} and will share an updated version soon.`,
      ctaLabel: 'View book progress',
      targetTab: 'books',
      targetSection: 'proofs',
      tone: 'info',
    };
  } else if (!hasManuscript && !activeBook.manualPublication && !activeBook.publishedDemo) {
    nextAction = {
      kind: 'upload_manuscript',
      title: 'Share your manuscript with your coordinator',
      description:
        'Direct file uploads inside the portal are not active yet. Send your manuscript to your Astralink publishing coordinator through Support.',
      ctaLabel: 'Message coordinator',
      targetTab: 'support',
      tone: 'info',
      unavailableActionNote: 'Direct portal file upload is coming soon — share via Support for now.',
    };
  } else if (allStatements.length > 0) {
    nextAction = {
      kind: 'view_earnings',
      title: pendingTotal > 0 ? 'Royalty statement ready' : 'View your earnings',
      description:
        pendingTotal > 0
          ? 'Your latest royalty statement is ready to review in Earnings.'
          : 'Review your published sales and settled royalty statements.',
      ctaLabel: 'View earnings',
      targetTab: 'earnings',
      tone: 'success',
    };
  } else {
    nextAction = {
      kind: 'all_caught_up',
      title: 'No action required',
      description: `Your book "${activeBook.title}" is currently in ${currentMilestoneLabel.toLowerCase()}. No action is needed from you right now.`,
      ctaLabel: 'View publishing journey',
      targetTab: 'books',
      targetSection: 'journey',
      tone: 'success',
    };
  }

  // Count actionable items across all books for notifications indicator
  const pendingAgreementCount = allAuthorAgreements.filter(
    ({ agreement }) =>
      invitationActive(agreement, atNow) &&
      (agreement.status === 'draft_link_created' || agreement.status === 'approved_by_admin'),
  ).length;
  const totalPendingProofCount = books.reduce((n, b) => n + pendingProofs(b).length, 0);

  return {
    books,
    activeBook,
    activeAgreement,
    allAuthorAgreements,
    progressPercent: progress.percent,
    currentMilestoneLabel,
    milestones,
    nextAction,
    activeBookProofs,
    activeBookFiles,
    activeBookEditions,
    fulfillment,
    earnings: {
      totalUnits,
      totalEarned,
      paidTotal,
      pendingTotal,
      activeBookStatements,
      allStatements,
    },
    supportConversations,
    openSupportCount,
    pendingActionsCount: pendingAgreementCount + totalPendingProofCount,
  };
}

/**
 * Generates an author-safe CSV royalty statement export containing ONLY authorized,
 * author-visible columns (no internal staff references or other authors' data).
 */
export function buildAuthorEarningsCsv(
  authorName: string,
  rows: readonly AuthorEarningsRow[],
): string {
  const esc = (value: string | number) => {
    const str = String(value ?? '');
    const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const header = ['Author', 'Book', 'Period', 'Channel', 'Net Copies', 'Royalty (INR)', 'Status', 'Payout Reference'];
  const lines = rows.map((row) => [
    esc(authorName),
    esc(row.bookTitle),
    esc(row.period),
    esc(row.channel),
    esc(row.units),
    esc((row.amount / 100).toFixed(2)),
    esc(row.status),
    esc(row.status === 'Paid' ? row.utrReference ?? '' : ''),
  ].join(','));
  return [header.map(esc).join(','), ...lines].join('\n');
}
