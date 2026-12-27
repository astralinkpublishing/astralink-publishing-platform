import type { AgreementState, DemoAgreement } from '../agreements/agreementModel';
import { agreementStates } from '../agreements/agreementModel.ts';
import type { Catalogue, Included, OpsState, PrintRun, Shipment } from '../books/distributionModel';
import type { Project, ProjectState, Proof, Version } from '../projects/projectModel';
import { currentProofs } from '../projects/projectModel.ts';
import type { RoyaltyState, Statement } from '../royalties/royaltyModel';
import type { SupportState, Ticket } from '../support/supportModel';
import { actionRequired } from '../support/supportModel.ts';
import type { Author } from './crmModel';

/**
 * Strictly non-sensitive author list preview projection.
 * Explicitly omits bankDetails, payoutInfo, and any government-ID fields.
 */
export type SafeAuthorListPreview = {
  id: string;
  name: string;
  penName?: string;
  title: string;
  plan?: string;
  category?: string;
  location?: string;
  portalEmail?: string;
  portalLinked: boolean;
  photo?: string;
  displayOrder?: number;
  showOnOurAuthors?: boolean;
};

export function sanitizeAuthorListPreview(author: Author): SafeAuthorListPreview {
  return {
    id: author.id,
    name: author.name,
    ...(author.penName ? { penName: author.penName } : {}),
    title: author.title,
    ...(author.plan ? { plan: author.plan } : {}),
    ...(author.category ? { category: author.category } : {}),
    ...(author.location ? { location: author.location } : {}),
    ...(author.portalEmail ? { portalEmail: author.portalEmail } : {}),
    portalLinked: Boolean(author.portalEmail?.trim()),
    ...(author.photo ? { photo: author.photo } : {}),
    ...(typeof author.displayOrder === 'number' ? { displayOrder: author.displayOrder } : {}),
    ...(typeof author.showOnOurAuthors === 'boolean'
      ? { showOnOurAuthors: author.showOnOurAuthors }
      : {}),
  };
}

export type ScopedProofItem = {
  proof: Proof;
  version: Version;
};

export type AuthorNextAction = {
  label: string;
  detail: string;
  href: string;
  tone: 'info' | 'warning' | 'success' | 'danger';
};

export type ScopedAuthorWorkspaceData = {
  /** Author-level projects strictly belonging to this author. */
  authorProjects: Project[];
  /** Currently selected project under this author (never leaks another author's project). */
  activeProject: Project | null;
  /** Strictly project-scoped records for activeProject (empty when activeProject is null). */
  projectAgreements: DemoAgreement[];
  projectFiles: Version[];
  projectApprovals: ScopedProofItem[];
  projectRuns: PrintRun[];
  projectIncludedCopies: Included[];
  projectShipments: Shipment[];
  projectCatalogue: Catalogue[];
  projectRoyalties: Statement[];
  projectSupport: Ticket[];
  /** Distinct author-level rollups (never merged into project-scoped tabs). */
  authorAllAgreements: DemoAgreement[];
  authorAllRoyalties: Statement[];
  authorAllSupport: Ticket[];
  /** Derived single most relevant next action for this author & selected project. */
  nextAction: AuthorNextAction;
};

export function scopeAuthorWorkspaceData(input: {
  author: Author;
  projects: ProjectState;
  agreements: AgreementState;
  ops: OpsState;
  royalties: RoyaltyState;
  support: SupportState;
  selectedProjectId?: string;
}): ScopedAuthorWorkspaceData {
  const { author, projects, agreements, ops, royalties, support, selectedProjectId } = input;

  const authorProjects = projects.filter((p) => p.authorId === author.id);
  const activeProject =
    (selectedProjectId ? authorProjects.find((p) => p.id === selectedProjectId) : undefined) ??
    authorProjects[0] ??
    null;

  const authorAllAgreements = agreements.filter((a) => a.authorId === author.id);
  const authorAllRoyalties = royalties.statements.filter((r) => r.authorId === author.id);
  const authorAllSupport = support.filter((t) => t.authorId === author.id);

  if (!activeProject) {
    const nextAction: AuthorNextAction = !author.portalEmail
      ? {
          label: 'Link Author Portal email',
          detail: 'Bind a verified Google email so this author can sign in to the Author Portal.',
          href: `#/authors/${encodeURIComponent(author.id)}`,
          tone: 'warning',
        }
      : {
          label: 'Create first publishing project',
          detail: 'Start a publishing project to manage manuscript files, agreement, proofs and royalties.',
          href: `#/projects/new/${encodeURIComponent(author.id)}`,
          tone: 'info',
        };

    return {
      authorProjects,
      activeProject: null,
      projectAgreements: [],
      projectFiles: [],
      projectApprovals: [],
      projectRuns: [],
      projectIncludedCopies: [],
      projectShipments: [],
      projectCatalogue: [],
      projectRoyalties: [],
      projectSupport: [],
      authorAllAgreements,
      authorAllRoyalties,
      authorAllSupport,
      nextAction,
    };
  }

  const projectId = activeProject.id;

  const projectAgreements = authorAllAgreements.filter((a) => a.projectId === projectId);
  const projectFiles = [...activeProject.versions];
  const projectApprovals: ScopedProofItem[] = currentProofs(activeProject)
    .map((proof) => {
      const version = activeProject.versions.find((v) => v.id === proof.versionId);
      return version ? { proof, version } : null;
    })
    .filter((item): item is ScopedProofItem => item !== null);

  const projectRuns = ops.runs.filter((r) => r.projectId === projectId);
  const projectIncludedCopies = ops.included.filter((o) => o.projectId === projectId);
  const projectShipments = ops.shipments.filter((s) => s.projectId === projectId);
  const projectCatalogue = ops.catalogue.filter((c) => c.projectId === projectId);
  const projectRoyalties = authorAllRoyalties.filter((r) => r.projectId === projectId);
  const projectSupport = authorAllSupport.filter((t) => t.projectId === projectId);

  const nextAction = deriveNextAction({
    author,
    project: activeProject,
    projectAgreements,
    projectApprovals,
    projectRoyalties,
    projectSupport,
  });

  return {
    authorProjects,
    activeProject,
    projectAgreements,
    projectFiles,
    projectApprovals,
    projectRuns,
    projectIncludedCopies,
    projectShipments,
    projectCatalogue,
    projectRoyalties,
    projectSupport,
    authorAllAgreements,
    authorAllRoyalties,
    authorAllSupport,
    nextAction,
  };
}

function deriveNextAction(input: {
  author: Author;
  project: Project;
  projectAgreements: DemoAgreement[];
  projectApprovals: ScopedProofItem[];
  projectRoyalties: Statement[];
  projectSupport: Ticket[];
}): AuthorNextAction {
  const { author, project, projectAgreements, projectApprovals, projectRoyalties, projectSupport } = input;
  const latestAgreement = projectAgreements.at(-1);

  if (!author.portalEmail?.trim()) {
    return {
      label: 'Bind Author Portal email',
      detail: 'Link a Google email in Profile so the author can access agreements, proofs and royalties.',
      href: `#/authors/${encodeURIComponent(author.id)}`,
      tone: 'warning',
    };
  }

  const urgentTicket = projectSupport.find(actionRequired);
  if (urgentTicket) {
    return {
      label: `Reply to support ticket (${urgentTicket.id})`,
      detail: urgentTicket.subject,
      href: `#/support/${encodeURIComponent(urgentTicket.id)}`,
      tone: 'warning',
    };
  }

  if (!latestAgreement || latestAgreement.status === 'cancelled') {
    return {
      label: 'Prepare publishing agreement',
      detail: `No active agreement for "${project.title}".`,
      href: `#/agreements/${encodeURIComponent(project.id)}`,
      tone: 'info',
    };
  }

  if (latestAgreement.status !== 'signed_and_executed') {
    return {
      label: `Review agreement (${agreementStates[latestAgreement.status]})`,
      detail: `Complete execution for "${project.title}" before final production closure.`,
      href: `#/agreements/${encodeURIComponent(project.id)}`,
      tone: 'warning',
    };
  }

  const revisionProof = projectApprovals.find((item) => item.proof.state === 'changes_requested');
  if (revisionProof) {
    return {
      label: 'Address requested proof revisions',
      detail: `${revisionProof.version.name} requires updated design files.`,
      href: `#/projects/${encodeURIComponent(project.id)}/proofs`,
      tone: 'danger',
    };
  }

  const pendingProof = projectApprovals.find((item) => item.proof.state === 'pending');
  if (pendingProof) {
    return {
      label: 'Track pending proof approval',
      detail: `Awaiting author review on ${pendingProof.version.name}.`,
      href: `#/projects/${encodeURIComponent(project.id)}/proofs`,
      tone: 'info',
    };
  }

  const openTask = project.tasks.find((t) => t.state !== 'completed');
  if (openTask) {
    return {
      label: 'Review active production tasks',
      detail: `${project.tasks.filter((t) => t.state !== 'completed').length} open task(s) on "${project.title}".`,
      href: `#/projects/${encodeURIComponent(project.id)}/tasks`,
      tone: 'info',
    };
  }

  const pendingRoyalty = projectRoyalties.find((r) => r.status !== 'Paid' && r.amount > 0);
  if (pendingRoyalty) {
    return {
      label: 'Review pending royalty settlement',
      detail: `Statement ${pendingRoyalty.id} (${pendingRoyalty.period}) is ${pendingRoyalty.status}.`,
      href: `#/royalties/${encodeURIComponent(pendingRoyalty.id)}`,
      tone: 'warning',
    };
  }

  return {
    label: 'Open project workspace',
    detail: `"${project.title}" is on track with no immediate blockers.`,
    href: `#/projects/${encodeURIComponent(project.id)}/overview`,
    tone: 'success',
  };
}
