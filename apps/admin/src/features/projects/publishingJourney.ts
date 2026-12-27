import { agreementStates, agreementTemplates, currentAgreement } from '../agreements/agreementModel.ts';
import type { AgreementState } from '../agreements/agreementModel.ts';
import { evidence } from '../books/distributionModel.ts';
import type { OpsState } from '../books/distributionModel.ts';
import { currentProofs, currentVersion, fileKinds, formats, taskKinds } from './projectModel.ts';
import type { FileKind, Project, TaskKind } from './projectModel.ts';

export type JourneyStepStatus =
  | 'completed'
  | 'current'
  | 'blocked'
  | 'not_applicable'
  | 'upcoming';

export const stepStatusLabels: Record<JourneyStepStatus, string> = {
  completed: 'Completed',
  current: 'Current',
  blocked: 'Blocked',
  not_applicable: 'Not applicable',
  upcoming: 'Upcoming',
};

export type JourneyStep = {
  id: string;
  label: string;
  done: boolean;
  href: string;
  detail?: string;
  status?: JourneyStepStatus;
  blockerReason?: string;
  evidence?: string;
  required?: boolean;
};

export type JourneyMilestone = {
  id: string;
  label: string;
  steps: JourneyStep[];
};

export type WorkflowProgressSummary = {
  completed: number;
  total: number;
  percent: number;
  blocked: number;
  current: number;
  upcoming: number;
  notApplicable: number;
};

export type StaleProofWarning = {
  editionId: string;
  kind: FileKind;
  versionId: string;
  versionName: string;
  reason: string;
};

export type ProjectBlocker = {
  id: string;
  milestone: string;
  label: string;
  reason: string;
  href: string;
};

export type ExternalIntegrationState = {
  provider: 'zoho_payments' | 'zoho_books' | 'medusa';
  label: string;
  role: string;
  status: 'pending_transport' | 'not_configured';
  statusLabel: string;
  detail: string;
};

export type FinalReviewGateSummary = {
  allowed: false;
  trustedBackendRequired: true;
  modeLabel: string;
  summary: string;
  blockers: ProjectBlocker[];
};

export type ProjectJourneySummary = {
  milestones: JourneyMilestone[];
  progress: WorkflowProgressSummary;
  currentMilestone: {
    id: string;
    label: string;
    status: JourneyStepStatus;
    progress: WorkflowProgressSummary;
  } | null;
  nextAction: {
    label: string;
    detail: string;
    href: string;
    status: JourneyStepStatus;
    blockerReason?: string;
  };
  blockers: ProjectBlocker[];
  staleProofs: StaleProofWarning[];
  integrations: ExternalIntegrationState[];
  finalReviewGate: FinalReviewGateSummary;
};

export function resolveStepStatus(step: JourneyStep): JourneyStepStatus {
  if (step.status) return step.status;
  if (step.required === false) return 'not_applicable';
  if (step.done) return 'completed';
  if (step.blockerReason) return 'blocked';
  return 'upcoming';
}

/**
 * Computes strictly required-task progress.
 * Excludes `not_applicable` / `required === false` items and safely handles 0 required tasks.
 */
export function workflowProgress(steps: readonly JourneyStep[]): WorkflowProgressSummary {
  let completed = 0;
  let total = 0;
  let blocked = 0;
  let current = 0;
  let upcoming = 0;
  let notApplicable = 0;

  for (const step of steps) {
    const status = resolveStepStatus(step);
    if (status === 'not_applicable' || step.required === false) {
      notApplicable += 1;
      continue;
    }
    total += 1;
    if (step.done || status === 'completed') {
      completed += 1;
    } else if (status === 'blocked') {
      blocked += 1;
    } else if (status === 'current') {
      current += 1;
    } else {
      upcoming += 1;
    }
  }

  return {
    completed,
    total,
    percent: total > 0 ? Math.round((100 * completed) / total) : 0,
    blocked,
    current,
    upcoming,
    notApplicable,
  };
}

export function projectAgreement(project: Project, agreements: AgreementState) {
  return currentAgreement(
    agreements.filter((a) => a.authorId === project.authorId && a.bookId === project.bookId),
    project.id,
  );
}

export function detectStaleProofs(project: Project): StaleProofWarning[] {
  const warnings: StaleProofWarning[] = [];
  const manuscript = currentVersion(project, 'manuscript', null);
  const currentDecisions = currentProofs(project);

  for (const edition of project.editions) {
    const kinds: FileKind[] =
      edition.format === 'ebook'
        ? ['front_cover', 'ebook_asset']
        : ['front_cover', 'print_cover', 'interior'];

    for (const kind of kinds) {
      const current = currentVersion(project, kind, edition.id);
      if (!current) continue;

      const currentProof = currentDecisions.find(
        (item) => item.versionId === current.id && item.editionId === edition.id,
      );

      // Case 1: Current version's approval predates the current manuscript or file timestamp
      if (currentProof?.state === 'approved_demo') {
        const proofTime = Date.parse(currentProof.at);
        const fileTime = Date.parse(current.at);
        const manuscriptTime = manuscript ? Date.parse(manuscript.at) : NaN;

        if (manuscript && Number.isFinite(manuscriptTime) && proofTime < manuscriptTime) {
          warnings.push({
            editionId: edition.id,
            kind,
            versionId: current.id,
            versionName: current.name,
            reason: `Current manuscript (${manuscript.name}) was updated after this proof was approved.`,
          });
          continue;
        }
        if (Number.isFinite(fileTime) && proofTime < fileTime) {
          warnings.push({
            editionId: edition.id,
            kind,
            versionId: current.id,
            versionName: current.name,
            reason: `Proof approval predates ${current.name} (v${current.number}).`,
          });
          continue;
        }
      }

      // Case 2: An older version of the same kind/edition was approved, but a newer version superseded it without new approval
      const olderApproved = project.proofs.find((proof) => {
        if (proof.editionId !== edition.id || proof.versionId === current.id) return false;
        if (proof.state !== 'approved_demo') return false;
        const v = project.versions.find((x) => x.id === proof.versionId);
        return Boolean(v && v.kind === kind && v.editionId === edition.id);
      });

      if (olderApproved && currentProof?.state !== 'approved_demo') {
        warnings.push({
          editionId: edition.id,
          kind,
          versionId: current.id,
          versionName: current.name,
          reason: `Previous ${fileKinds[kind].toLowerCase()} approval was superseded by v${current.number} (${current.name}).`,
        });
      }
    }
  }

  return warnings;
}

export function publishingJourney(
  project: Project,
  agreements: AgreementState,
  ops: OpsState,
  demo: boolean,
): JourneyMilestone[] {
  const p = project;
  const projectUrl = '#/projects/' + encodeURIComponent(p.id);
  const bookUrl = '#/books/' + encodeURIComponent(p.bookId);
  const agreementUrl = '#/agreements/' + encodeURIComponent(p.id);
  const a = projectAgreement(p, agreements);
  const executed = Boolean(
    a?.status === 'signed_and_executed' &&
      a.execution?.authorConsent &&
      a.execution.authorSignedAt &&
      a.execution.publisherApprovedAt &&
      a.execution.verificationCode,
  );
  const terms = a?.snapshot.terms;
  // Existing contracts contain free text. Only the known unchanged presets supply automatic scope hints.
  const packagePreset = agreementTemplates.find(
    (preset) =>
      terms?.templateName === preset.terms.templateName &&
      terms.deliverables.length === preset.terms.deliverables.length &&
      preset.terms.deliverables.every((item) => terms.deliverables.includes(item)),
  );
  const digital = packagePreset?.id === 'digital_first';
  const manuscript = currentVersion(p, 'manuscript', null);
  const finalManuscript = Boolean(manuscript && p.finalManuscriptId === manuscript.id);
  const staleWarnings = detectStaleProofs(p);

  const milestones: JourneyMilestone[] = [
    {
      id: 'contract',
      label: 'Agreement',
      steps: [
        {
          id: 'contract-draft',
          label: 'Prepare agreement',
          done: Boolean(a && a.status !== 'cancelled'),
          href: agreementUrl,
          detail: a ? `${a.snapshot.plan} · ${agreementStates[a.status]}` : 'No agreement recorded yet.',
          evidence: a ? `${a.id} (${agreementStates[a.status]})` : undefined,
        },
        {
          id: 'contract-executed',
          label: 'Record signed agreement',
          done: executed,
          href: agreementUrl,
          detail: executed
            ? `Executed · Ref ${a?.execution?.verificationCode ?? ''}`
            : a?.status === 'cancelled'
              ? 'Agreement was cancelled; prepare a fresh agreement.'
              : 'Agreement-first purchasing requires signed execution before closure.',
          blockerReason:
            a?.status === 'cancelled'
              ? 'Agreement cancelled — active signed contract required.'
              : undefined,
          evidence: executed && a?.execution?.verificationCode ? `Cert ${a.execution.verificationCode}` : undefined,
        },
      ],
    },
    {
      id: 'manuscript',
      label: 'Manuscript',
      steps: [
        {
          id: 'manuscript-received',
          label: 'Receive manuscript',
          done: Boolean(manuscript),
          href: projectUrl + '/files',
          detail: manuscript ? `${manuscript.name} (v${manuscript.number})` : 'Register manuscript version metadata.',
          evidence: manuscript ? `${manuscript.id} · v${manuscript.number}` : undefined,
        },
        {
          id: 'manuscript-final',
          label: 'Select current final manuscript',
          done: finalManuscript,
          href: projectUrl + '/files',
          detail: finalManuscript
            ? `Locked to ${manuscript?.name}`
            : manuscript && p.finalManuscriptId && p.finalManuscriptId !== manuscript.id
              ? 'Newer manuscript uploaded — re-confirm final manuscript.'
              : 'Confirm current manuscript version as final.',
          blockerReason:
            manuscript && p.finalManuscriptId && p.finalManuscriptId !== manuscript.id
              ? 'Prior final manuscript was invalidated by a newer upload.'
              : undefined,
          evidence: finalManuscript && manuscript ? `Final ${manuscript.id}` : undefined,
        },
      ],
    },
  ];

  if (!packagePreset) {
    milestones[0].steps.push({
      id: 'contract-scope',
      label: 'Review contracted services and payment terms',
      done: false,
      href: agreementUrl,
      status: 'blocked',
      detail: 'Custom or unrecorded scope requires confirmation.',
      blockerReason: 'Contract does not match a standard preset; manual scope confirmation is required.',
    });
  }
  if (executed && (packagePreset || a?.planPrice || a?.paymentScheduleNote)) {
    milestones[0].steps.push({
      id: 'contract-payment',
      label: 'Verify publishing payment',
      done: false,
      href: projectUrl + '/payment',
      status: 'blocked',
      detail: 'Waiting for trusted Zoho Payments / Medusa reconciliation.',
      blockerReason: 'Trusted Zoho Payments provider transport is not yet active; client cannot bypass payment verification.',
      evidence: 'Zoho Payments · Pending provider transport',
    });
  }

  if (packagePreset) {
    const kinds: TaskKind[] = digital ? ['proofreading'] : ['editorial_review', 'editing', 'proofreading'];
    milestones[1].steps.push(
      ...kinds.map((kind) => {
        const completedTask = manuscript
          ? p.tasks.find((t) => t.kind === kind && t.versionId === manuscript.id && t.state === 'completed')
          : undefined;
        const staleTask =
          !completedTask && manuscript
            ? p.tasks.find((t) => t.kind === kind && t.state === 'completed' && t.versionId !== manuscript.id)
            : undefined;
        return {
          id: 'manuscript-' + kind,
          label: taskKinds[kind] + ' of current manuscript',
          done: Boolean(completedTask),
          href: projectUrl + '/tasks',
          detail: completedTask
            ? `${completedTask.assignee} · ${completedTask.id}`
            : staleTask
              ? `Completed on older version (${staleTask.versionId ?? 'unlinked'}); re-verify for current manuscript.`
              : 'Assign and complete on current manuscript version.',
          blockerReason: staleTask
            ? `${taskKinds[kind]} was completed on an earlier version and must be re-verified on ${manuscript?.name ?? 'current manuscript'}.`
            : undefined,
          evidence: completedTask ? `${completedTask.id} (${completedTask.assignee})` : undefined,
        };
      }),
    );
  }

  if (packagePreset && !p.editions.some((edition) => !digital || edition.format === 'ebook')) {
    milestones.push({
      id: 'editions',
      label: 'Editions',
      steps: [
        {
          id: 'edition-setup',
          label: digital ? 'Add the contracted ebook edition' : 'Add contracted editions',
          done: false,
          href: projectUrl + '/editions',
          detail: digital
            ? 'Digital-first contract requires an eBook edition.'
            : 'Configure Paperback, Hardcover, or eBook editions.',
        },
      ],
    });
  }

  const currentDecisions = currentProofs(p);
  for (const edition of p.editions) {
    if (digital && edition.format !== 'ebook') continue;
    const steps: JourneyStep[] = [];
    const design: FileKind[] = edition.format === 'ebook' ? ['front_cover', 'ebook_asset'] : ['print_cover', 'interior'];
    if (edition.format !== 'ebook' && currentVersion(p, 'front_cover', edition.id)) design.unshift('front_cover');
    let proofsComplete = true;

    for (const kind of design) {
      const current = currentVersion(p, kind, edition.id);
      const proof = currentDecisions.find((item) => item.versionId === current?.id && item.editionId === edition.id);
      const stale = staleWarnings.find((w) => w.editionId === edition.id && w.kind === kind);
      const approved = Boolean(
        demo &&
          proof?.state === 'approved_demo' &&
          manuscript &&
          Date.parse(proof.at) >= Date.parse(manuscript.at) &&
          current &&
          Date.parse(proof.at) >= Date.parse(current.at),
      );
      proofsComplete &&= approved;

      let proofBlocker: string | undefined;
      let proofDetail = 'Current-version approval required.';
      if (approved) {
        proofDetail = `Demo-approved (${new Date(proof!.at).toLocaleDateString()})`;
      } else if (proof?.state === 'changes_requested') {
        proofDetail = 'Author requested a revision.';
        proofBlocker = `Revision requested on ${current?.name ?? fileKinds[kind]}.`;
      } else if (stale) {
        proofDetail = stale.reason;
        proofBlocker = stale.reason;
      } else if (!demo && proof?.state === 'approved_demo') {
        proofDetail = 'Synthetic demo approval cannot satisfy live verification.';
        proofBlocker = 'Live mode rejects demo proof approvals; trusted verification required.';
      } else if (proof?.state === 'pending') {
        proofDetail = 'Pending author proof review.';
      }

      steps.push(
        {
          id: `${edition.id}-${kind}-file`,
          label: 'Record ' + fileKinds[kind].toLowerCase(),
          done: Boolean(current),
          href: projectUrl + '/files',
          detail: current ? `${current.name} (v${current.number})` : 'No current version registered.',
          evidence: current ? `${current.id} · v${current.number}` : undefined,
        },
        {
          id: `${edition.id}-${kind}-proof`,
          label: 'Approve current ' + fileKinds[kind].toLowerCase(),
          done: approved,
          href: projectUrl + '/proofs',
          detail: proofDetail,
          blockerReason: proofBlocker,
          evidence: approved && current ? `Proof ${current.id} (demo)` : undefined,
        },
      );
    }

    if (packagePreset) {
      const isbnDone = demo && edition.isbnStatus === 'reviewed_demo';
      const isbnBlockedLive = !demo && edition.isbnStatus === 'reviewed_demo';
      steps.push({
        id: edition.id + '-isbn',
        label: 'Verify ISBN',
        done: isbnDone,
        href: projectUrl + '/editions',
        detail: isbnDone
          ? 'ISBN reviewed (demo fixture)'
          : isbnBlockedLive
            ? 'Live mode requires authoritative ISBN verification.'
            : 'Record ISBN review in Editions.',
        blockerReason: isbnBlockedLive
          ? 'Demo ISBN review is not authoritative in live mode.'
          : undefined,
        evidence: isbnDone ? `${edition.id} · reviewed_demo` : undefined,
      });
    }

    const currentEvidence = proofsComplete ? evidence(p, edition.id) : null;
    const runs = ops.runs.filter(
      (run) => run.projectId === p.id && run.editionId === edition.id && run.evidence === currentEvidence,
    );
    const staleRun = ops.runs.find(
      (run) => run.projectId === p.id && run.editionId === edition.id && run.evidence !== currentEvidence,
    );

    if (edition.format !== 'ebook' && (runs.length || staleRun || (!digital && terms && terms.authorCopiesIncluded > 0))) {
      const inspectedRun = runs.find((run) => run.state === 'completed');
      steps.push({
        id: edition.id + '-print',
        label: 'Pass print inspection',
        done: Boolean(inspectedRun),
        href: bookUrl + '/printing',
        detail: inspectedRun
          ? `Run ${inspectedRun.id} completed (${inspectedRun.quantity} copies)`
          : staleRun
            ? `Print run ${staleRun.id} evidence is stale after file changes.`
            : 'Complete print run inspection against current proofs.',
        blockerReason:
          !inspectedRun && staleRun
            ? `Print run ${staleRun.id} was invalidated because proof evidence changed.`
            : undefined,
        evidence: inspectedRun ? inspectedRun.id : undefined,
      });
    }

    const entitlements = ops.included.filter(
      (item) => item.projectId === p.id && item.editionId === edition.id,
    );
    if (edition.format !== 'ebook' && entitlements.length) {
      const complete = entitlements.every((item) => {
        const delivered = ops.shipments.filter(
          (sh) =>
            sh.orderId === item.id &&
            sh.projectId === p.id &&
            sh.editionId === edition.id &&
            sh.state === 'delivered' &&
            runs.some((run) => run.id === sh.runId && run.state === 'completed'),
        );
        return delivered.reduce((count, sh) => count + sh.quantity, 0) >= item.quantity;
      });
      steps.push({
        id: edition.id + '-delivery',
        label: 'Confirm author copy delivery',
        done: complete,
        href: bookUrl + '/dispatch',
        detail: complete ? 'All entitled author copies delivered.' : 'Pack, ship, and confirm delivery.',
      });
    }

    if (edition.format === 'ebook') {
      steps.push({
        id: `${edition.id}-physical-na`,
        label: 'Physical printing & author copy dispatch',
        done: false,
        required: false,
        status: 'not_applicable',
        href: projectUrl + '/editions',
        detail: 'Not applicable for eBook edition.',
      });
    }

    if (packagePreset) {
      const publishedRecord = currentEvidence
        ? ops.catalogue.find(
            (record) =>
              record.projectId === p.id &&
              record.editionId === edition.id &&
              record.state === 'published_demo' &&
              record.evidence === currentEvidence,
          )
        : undefined;
      steps.push({
        id: edition.id + '-distribution',
        label: 'Review publication and distribution record',
        href: bookUrl + '/publication',
        done: Boolean(publishedRecord),
        detail: publishedRecord
          ? 'Preview catalogue release matches current evidence.'
          : 'Confirm distribution & Medusa storefront publication.',
        evidence: publishedRecord ? `${edition.id} · published_demo` : undefined,
      });
    }

    milestones.push({ id: edition.id, label: formats[edition.format] + ' · ' + edition.language, steps });
  }

  if (terms && terms.authorCopiesIncluded > 0) {
    const count = ops.included
      .filter(
        (item) =>
          item.projectId === p.id &&
          p.editions.some((edition) => edition.id === item.editionId && edition.format !== 'ebook'),
      )
      .reduce((total, item) => total + item.quantity, 0);
    milestones.push({
      id: 'copies',
      label: 'Author copies',
      steps: [
        {
          id: 'copy-entitlements',
          label: 'Record the contracted author copy entitlement',
          done: count >= terms.authorCopiesIncluded,
          href: bookUrl + '/dispatch',
          detail: count + ' recorded / ' + terms.authorCopiesIncluded + ' contracted',
          evidence: count >= terms.authorCopiesIncluded ? `${count} copies allocated` : undefined,
        },
      ],
    });
  }

  // Assign deterministic step statuses (completed / blocked / current / not_applicable / upcoming)
  let assignedCurrent = false;
  for (const milestone of milestones) {
    for (const step of milestone.steps) {
      if (step.status === 'not_applicable' || step.required === false) {
        step.status = 'not_applicable';
        continue;
      }
      if (step.done) {
        step.status = 'completed';
        continue;
      }
      if (step.status === 'blocked' || step.blockerReason) {
        step.status = 'blocked';
        continue;
      }
      if (!assignedCurrent) {
        step.status = 'current';
        assignedCurrent = true;
      } else {
        step.status = 'upcoming';
      }
    }
  }

  return milestones;
}

export function summarizePublishingJourney(
  project: Project,
  agreements: AgreementState,
  ops: OpsState,
  demo: boolean,
): ProjectJourneySummary {
  const milestones = publishingJourney(project, agreements, ops, demo);
  const allSteps = milestones.flatMap((m) => m.steps);
  const progress = workflowProgress(allSteps);
  const staleProofs = detectStaleProofs(project);

  const blockers: ProjectBlocker[] = [];
  for (const milestone of milestones) {
    for (const step of milestone.steps) {
      const status = resolveStepStatus(step);
      if (status === 'blocked') {
        blockers.push({
          id: step.id,
          milestone: milestone.label,
          label: step.label,
          reason: step.blockerReason || step.detail || 'Blocked pending required verification.',
          href: step.href,
        });
      }
    }
  }

  const activeMilestoneObj =
    milestones.find((m) =>
      m.steps.some((s) => {
        const st = resolveStepStatus(s);
        return st === 'blocked' || st === 'current' || st === 'upcoming';
      }),
    ) ?? milestones.at(-1) ?? null;

  const currentMilestone = activeMilestoneObj
    ? (() => {
        const mProgress = workflowProgress(activeMilestoneObj.steps);
        const status: JourneyStepStatus =
          mProgress.blocked > 0
            ? 'blocked'
            : mProgress.total > 0 && mProgress.completed === mProgress.total
              ? 'completed'
              : mProgress.current > 0
                ? 'current'
                : 'upcoming';
        return {
          id: activeMilestoneObj.id,
          label: activeMilestoneObj.label,
          status,
          progress: mProgress,
        };
      })()
    : null;

  const firstCurrent = allSteps.find((s) => resolveStepStatus(s) === 'current');
  const firstBlocked = allSteps.find((s) => resolveStepStatus(s) === 'blocked');
  const focusStep = firstBlocked ?? firstCurrent;

  const nextAction = focusStep
    ? {
        label: focusStep.label,
        detail: focusStep.blockerReason || focusStep.detail || 'Open the linked workspace step.',
        href: focusStep.href,
        status: resolveStepStatus(focusStep),
        blockerReason: focusStep.blockerReason,
      }
    : {
        label: 'All recorded steps complete — awaiting trusted backend review',
        detail:
          'Final project closure is evaluated by the trusted backend reviewer (`ppms_final_reviews`), never via a client button override.',
        href: `#/projects/${encodeURIComponent(project.id)}/overview`,
        status: 'completed' as const,
      };

  const a = projectAgreement(project, agreements);
  const integrations: ExternalIntegrationState[] = [
    {
      provider: 'zoho_payments',
      label: 'Zoho Payments',
      role: 'Verified publishing payment status',
      status: 'pending_transport',
      statusLabel: 'Pending provider transport',
      detail: a?.paymentScheduleNote
        ? `Contract note: ${a.paymentScheduleNote}. Live Zoho Payments webhook reconciliation is not yet connected.`
        : 'Live Zoho Payments webhook reconciliation is not yet connected. Unverified payment remains blocked.',
    },
    {
      provider: 'zoho_books',
      label: 'Zoho Books',
      role: 'Accounting & invoice reference',
      status: 'pending_transport',
      statusLabel: 'Reference sync pending',
      detail:
        'Invoice references synchronize independently of payment authorization once Zoho Books provider transport is active.',
    },
    {
      provider: 'medusa',
      label: 'Medusa Commerce',
      role: 'Storefront orders & catalogue publishing',
      status: 'pending_transport',
      statusLabel: 'Pending storefront sync',
      detail:
        'Storefront order reconciliation and catalogue publication remain external to Admin; configure Medusa Admin URL in Settings.',
    },
  ];

  // Final closure always requires authoritative backend evidence — never client override
  const gateBlockers: ProjectBlocker[] = [
    ...blockers,
    ...(project.state !== 'active'
      ? [
          {
            id: 'gate-project-state',
            milestone: 'Final Review',
            label: 'Project must be active',
            reason: `Current project state is "${project.state}".`,
            href: `#/projects/${encodeURIComponent(project.id)}/overview`,
          },
        ]
      : []),
    {
      id: 'gate-trusted-backend',
      milestone: 'Final Review',
      label: 'Trusted backend final review required',
      reason: demo
        ? 'Demo/synthetic evidence cannot approve final publication closure. Authoritative server evidence (`ppms_trusted_completion_evidence`) and authorized reviewer claim (`ppmsFinalReviewer`) are required.'
        : 'Authoritative backend evidence (`ppms_trusted_completion_evidence`) and a signed transaction by an authorized reviewer (`ppmsFinalReviewer`) are required before closure.',
      href: `#/projects/${encodeURIComponent(project.id)}/overview`,
    },
  ];

  return {
    milestones,
    progress,
    currentMilestone,
    nextAction,
    blockers,
    staleProofs,
    integrations,
    finalReviewGate: {
      allowed: false,
      trustedBackendRequired: true,
      modeLabel: demo
        ? 'Demo preview · synthetic evidence only'
        : 'Live mode · authoritative backend verification',
      summary:
        'Final closure is locked to the trusted backend reviewer and invalidates automatically if underlying manuscript, agreement, payment, or proof evidence changes.',
      blockers: gateBlockers,
    },
  };
}
