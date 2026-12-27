import {
  assertPreviewOnlyMutation,
  type AppRuntimeMode,
} from '../../domain/appMode.ts';
import {
  addTask,
  addVersion,
  currentVersion,
  selectFinal,
  setStage,
  updateTask,
} from '../projects/projectModel.ts';
import type { Project, ProjectState, TaskKind } from '../projects/projectModel.ts';
import type { Author, CrmState } from '../authors/crmModel.ts';
import type {
  AuthorProfileUpdateRequest,
  AuthorSubmissionsState,
  AutomationEvent,
  AutomationLogEntry,
  AutomationNotification,
  CentralSubmissionQueueItem,
  CoverBriefAttachment,
  CoverBriefExternalLink,
  CoverDesignBrief,
  CoverReferenceFormat,
  DiscussionChannel,
  ExternalLinkStatus,
  ManuscriptFormat,
  ManuscriptSubmission,
  MessageReference,
  MessageVisibility,
  PhotoCropSpec,
  ProfilePhotoFormat,
  ProjectDiscussionMessage,
  PublicAuthorSyncPayload,
  SubmissionMethod,
} from './types.ts';
import {
  isCoverReferenceFormat,
  isManuscriptFormat,
  isProfilePhotoFormat,
  sanitizeFileName,
  validateAuthorUploadFile,
  validateExternalHttpsLink,
} from './validation.ts';

function nextSeqId(prefix: string, existingIds: string[]): string {
  let n = existingIds.length + 1;
  while (existingIds.includes(`${prefix}-${String(n).padStart(2, '0')}`)) {
    n += 1;
  }
  return `${prefix}-${String(n).padStart(2, '0')}`;
}

function isProjectMutable(project: Project | undefined): project is Project {
  return Boolean(project && project.state === 'active' && !project.publishedDemo);
}

/**
 * Pure, idempotent Workflow Automation Engine.
 *
 * Guarantees:
 * - Same `event.eventId` is never processed twice (idempotency guard).
 * - Tasks are deduplicated by `(projectId, taskKind)` — revised submissions reopen/update
 *   the existing editorial review task instead of creating duplicates.
 * - NEVER auto-approves manuscripts, cover designs, or publication decisions (`publishedDemo` is untouched).
 */
export function dispatchAutomationEvent(
  state: AuthorSubmissionsState,
  projects: ProjectState,
  event: AutomationEvent,
  options?: { mode?: AppRuntimeMode },
): { submissions: AuthorSubmissionsState; projects: ProjectState; deduplicated: boolean } {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Dispatching preview workflow automation');
  }
  if (state.processedEventIds.includes(event.eventId)) {
    const skippedLog: AutomationLogEntry = {
      id: nextSeqId('ALOG', state.automationLogs.map((l) => l.id)),
      eventId: event.eventId,
      eventType: event.type,
      projectId: event.projectId,
      authorId: event.authorId,
      outcome: 'deduplicated_skipped',
      details: `Duplicate automation event "${event.eventId}" skipped safely.`,
      at: event.at,
    };
    return {
      submissions: {
        ...state,
        automationLogs: [skippedLog, ...state.automationLogs],
      },
      projects,
      deduplicated: true,
    };
  }

  let nextProjects = projects;
  const newNotifications: AutomationNotification[] = [];
  let outcome: AutomationLogEntry['outcome'] = 'executed';
  let details = event.summary;

  const project = event.projectId ? nextProjects.find((p) => p.id === event.projectId) : undefined;

  const upsertProjectTask = (kind: TaskKind, defaultAssignee: string, reopenIfDone: boolean) => {
    if (!isProjectMutable(project)) return;
    const existing = project.tasks.find((t) => t.kind === kind);
    const targetAssignee = event.assignee?.trim() || defaultAssignee;
    if (!existing) {
      nextProjects = addTask(
        nextProjects,
        project.id,
        {
          kind,
          assignee: targetAssignee,
          due: '',
          versionId:
            event.versionId && project.versions.some((v) => v.id === event.versionId)
              ? event.versionId
              : null,
        },
        event.at,
      );
      details = `Created ${kind.replace('_', ' ')} task for ${targetAssignee} (manual review required).`;
    } else if (reopenIfDone && existing.state === 'completed') {
      nextProjects = updateTask(nextProjects, project.id, existing.id, 'pending', event.at);
      if (event.versionId && project.versions.some((v) => v.id === event.versionId)) {
        nextProjects = nextProjects.map((p) =>
          p.id === project.id
            ? {
                ...p,
                tasks: p.tasks.map((t) =>
                  t.id === existing.id
                    ? { ...t, versionId: event.versionId ?? t.versionId, assignee: targetAssignee }
                    : t,
                ),
              }
            : p,
        );
      }
      outcome = 'task_reopened';
      details = `Reopened existing ${kind.replace('_', ' ')} task (${existing.id}) without creating a duplicate.`;
    } else {
      // Update version link / assignee on existing active task without duplicating
      nextProjects = nextProjects.map((p) =>
        p.id === project.id
          ? {
              ...p,
              tasks: p.tasks.map((t) =>
                t.id === existing.id
                  ? {
                      ...t,
                      assignee: targetAssignee,
                      versionId:
                        event.versionId && p.versions.some((v) => v.id === event.versionId)
                          ? event.versionId
                          : t.versionId,
                    }
                  : t,
              ),
            }
          : p,
      );
      details = `Updated existing ${kind.replace('_', ' ')} task (${existing.id}) — duplicate task prevented.`;
    }
  };

  switch (event.type) {
    case 'manuscript_submitted': {
      upsertProjectTask('editorial_review', 'Meera Nair (Lead Editor)', false);
      if (isProjectMutable(project) && project.stage === 'initiated') {
        nextProjects = setStage(nextProjects, project.id, 'manuscript_received', event.at);
      }
      newNotifications.push({
        id: nextSeqId('NOTIF', state.notifications.map((n) => n.id)),
        eventId: event.eventId,
        recipientRole: 'editorial_team',
        recipientName: event.assignee || 'Editorial Team',
        projectId: event.projectId,
        authorId: event.authorId,
        title: 'New manuscript submitted for review',
        body: event.summary,
        at: event.at,
        read: false,
        deliveryMode: 'in_app_synthetic_preview',
      });
      break;
    }

    case 'revised_manuscript_submitted': {
      upsertProjectTask('editorial_review', 'Meera Nair (Lead Editor)', true);
      if (isProjectMutable(project) && project.stage === 'revision_required') {
        nextProjects = setStage(nextProjects, project.id, 'editorial_review', event.at);
      }
      newNotifications.push({
        id: nextSeqId('NOTIF', state.notifications.map((n) => n.id)),
        eventId: event.eventId,
        recipientRole: 'editorial_team',
        recipientName: event.assignee || 'Editorial Team',
        projectId: event.projectId,
        authorId: event.authorId,
        title: 'Revised manuscript submitted',
        body: event.summary,
        at: event.at,
        read: false,
        deliveryMode: 'in_app_synthetic_preview',
      });
      break;
    }

    case 'cover_brief_submitted': {
      upsertProjectTask('cover_design', 'Kabir Sen (Lead Cover Designer)', false);
      newNotifications.push({
        id: nextSeqId('NOTIF', state.notifications.map((n) => n.id)),
        eventId: event.eventId,
        recipientRole: 'design_team',
        recipientName: event.assignee || 'Design Team',
        projectId: event.projectId,
        authorId: event.authorId,
        title: 'Author cover design brief submitted',
        body: event.summary,
        at: event.at,
        read: false,
        deliveryMode: 'in_app_synthetic_preview',
      });
      break;
    }

    case 'cover_references_updated': {
      newNotifications.push({
        id: nextSeqId('NOTIF', state.notifications.map((n) => n.id)),
        eventId: event.eventId,
        recipientRole: 'design_team',
        recipientName: event.assignee || 'Assigned Designer',
        projectId: event.projectId,
        authorId: event.authorId,
        title: 'Cover brief references updated',
        body: event.summary,
        at: event.at,
        read: false,
        deliveryMode: 'in_app_synthetic_preview',
      });
      details = `Notified ${event.assignee || 'assigned designer'} of updated cover references.`;
      break;
    }

    case 'profile_update_submitted': {
      newNotifications.push({
        id: nextSeqId('NOTIF', state.notifications.map((n) => n.id)),
        eventId: event.eventId,
        recipientRole: 'admin_ops',
        recipientName: event.assignee || 'Editorial Operations',
        projectId: null,
        authorId: event.authorId,
        title: 'Author profile update pending review',
        body: event.summary,
        at: event.at,
        read: false,
        deliveryMode: 'in_app_synthetic_preview',
      });
      details = 'Queued author profile update review request (manual editorial approval required).';
      break;
    }

    case 'external_link_inaccessible': {
      newNotifications.push({
        id: nextSeqId('NOTIF', state.notifications.map((n) => n.id)),
        eventId: event.eventId,
        recipientRole: 'author',
        recipientName: event.assignee || 'Author',
        projectId: event.projectId,
        authorId: event.authorId,
        title: 'External link requires access permission',
        body: event.summary,
        at: event.at,
        read: false,
        deliveryMode: 'in_app_synthetic_preview',
      });
      details = 'Triggered external link access request to author.';
      break;
    }

    case 'revision_requested': {
      if (isProjectMutable(project) && project.stage !== 'revision_required') {
        nextProjects = setStage(nextProjects, project.id, 'revision_required', event.at);
      }
      newNotifications.push({
        id: nextSeqId('NOTIF', state.notifications.map((n) => n.id)),
        eventId: event.eventId,
        recipientRole: 'author',
        recipientName: event.assignee || 'Author',
        projectId: event.projectId,
        authorId: event.authorId,
        title: 'Editorial revision requested',
        body: event.summary,
        at: event.at,
        read: false,
        deliveryMode: 'in_app_synthetic_preview',
      });
      details = 'Author notified of revision request and project stage updated to Revision requested.';
      break;
    }

    case 'submission_approved': {
      // Only updates non-publishing workflow milestones after manual admin approval.
      // Never auto-publishes or flips publishedDemo.
      if (isProjectMutable(project)) {
        const nextStage =
          project.stage === 'initiated' ||
          project.stage === 'manuscript_received' ||
          project.stage === 'revision_required'
            ? 'editorial_review'
            : project.stage === 'editorial_review'
              ? 'design_in_progress'
              : null;
        if (nextStage) {
          nextProjects = setStage(nextProjects, project.id, nextStage, event.at);
          outcome = 'milestone_updated';
          details = `Workflow milestone advanced to ${nextStage.replaceAll('_', ' ')} following manual approval.`;
        }
      }
      newNotifications.push({
        id: nextSeqId('NOTIF', state.notifications.map((n) => n.id)),
        eventId: event.eventId,
        recipientRole: 'author',
        recipientName: event.assignee || 'Author',
        projectId: event.projectId,
        authorId: event.authorId,
        title: 'Submission approved by Astralink team',
        body: event.summary,
        at: event.at,
        read: false,
        deliveryMode: 'in_app_synthetic_preview',
      });
      break;
    }
  }

  const logEntry: AutomationLogEntry = {
    id: nextSeqId('ALOG', state.automationLogs.map((l) => l.id)),
    eventId: event.eventId,
    eventType: event.type,
    projectId: event.projectId,
    authorId: event.authorId,
    outcome,
    details,
    at: event.at,
  };

  return {
    submissions: {
      ...state,
      notifications: [...newNotifications, ...state.notifications],
      automationLogs: [logEntry, ...state.automationLogs],
      processedEventIds: [...state.processedEventIds, event.eventId],
    },
    projects: nextProjects,
    deduplicated: false,
  };
}

export interface SubmitManuscriptInput {
  projectId: string;
  authorId: string;
  method: SubmissionMethod;
  fileName: string;
  sizeBytes?: number | null;
  format?: ManuscriptFormat;
  externalUrl?: string;
  submissionNotes: string;
  assignedEditor: string;
  submittedBy?: 'author_portal_preview' | 'editorial_team';
  previewExcerpt?: string;
  eventId?: string;
}

export function submitManuscript(
  state: AuthorSubmissionsState,
  projects: ProjectState,
  input: SubmitManuscriptInput,
  at: string,
  options?: { mode?: AppRuntimeMode },
): { submissions: AuthorSubmissionsState; projects: ProjectState; created: ManuscriptSubmission } {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Submitting author manuscripts');
  }

  const project = projects.find((p) => p.id === input.projectId);
  if (!project) throw new Error('Publishing project not found.');

  if (input.eventId && state.processedEventIds.includes(input.eventId)) {
    throw new Error(`Duplicate submission event "${input.eventId}" rejected.`);
  }

  const safeName = sanitizeFileName(input.fileName);
  let resolvedFormat: ManuscriptFormat;
  let resolvedSize: number | null = null;
  let resolvedUrl: string | null = null;
  let resolvedProvider: string | null = null;
  let externalStatus: ExternalLinkStatus = 'accessible';

  if (input.method === 'direct_upload') {
    const check = validateAuthorUploadFile(safeName, input.sizeBytes ?? 0, 'manuscript');
    if (!check.valid || !check.normalizedExtension || !isManuscriptFormat(check.normalizedExtension)) {
      throw new Error(check.error ?? 'Invalid manuscript file.');
    }
    resolvedFormat = check.normalizedExtension;
    resolvedSize = input.sizeBytes ?? 0;
  } else {
    const urlCheck = validateExternalHttpsLink(input.externalUrl ?? '');
    if (!urlCheck.valid || !urlCheck.normalizedUrl) {
      throw new Error(urlCheck.error ?? 'Invalid external HTTPS link.');
    }
    const ext = safeName.split('.').pop()?.toLowerCase() ?? '';
    resolvedFormat = input.format ?? (isManuscriptFormat(ext) ? ext : 'pdf');
    resolvedUrl = urlCheck.normalizedUrl;
    resolvedProvider = urlCheck.provider;
    externalStatus = 'unchecked';
  }

  const duplicatePending = state.manuscripts.some(
    (m) =>
      m.projectId === input.projectId &&
      m.method === input.method &&
      m.fileName.toLowerCase() === safeName.toLowerCase() &&
      m.sizeBytes === resolvedSize &&
      m.externalUrl === resolvedUrl &&
      m.reviewStatus === 'submitted',
  );
  if (duplicatePending) {
    throw new Error('This manuscript submission is already queued for editorial review.');
  }

  const existingForProject = state.manuscripts.filter((m) => m.projectId === input.projectId);
  const versionNumber =
    existingForProject.reduce((max, item) => Math.max(max, item.versionNumber), 0) + 1;
  const isRevision = existingForProject.length > 0;

  let nextProjects = projects;
  let linkedVersionId: string | null = null;

  // Preserve existing manuscript versioning workflow inside projectModel (preview boundary only)
  if (isProjectMutable(project)) {
    nextProjects = addVersion(
      nextProjects,
      project.id,
      { kind: 'manuscript', editionId: null, name: safeName },
      at,
    );
    const updatedProject = nextProjects.find((p) => p.id === project.id);
    linkedVersionId = updatedProject
      ? (currentVersion(updatedProject, 'manuscript', null)?.id ?? null)
      : null;
  }

  const id = nextSeqId('MS', state.manuscripts.map((m) => m.id));
  const created: ManuscriptSubmission = {
    id,
    projectId: input.projectId,
    authorId: input.authorId,
    linkedVersionId,
    versionNumber,
    method: input.method,
    storageState:
      input.method === 'direct_upload'
        ? 'simulated_local_metadata'
        : 'external_https_reference',
    fileName: safeName,
    format: resolvedFormat,
    sizeBytes: resolvedSize,
    storagePath:
      input.method === 'direct_upload'
        ? `preview-metadata/projects/${input.projectId}/manuscripts/v${versionNumber}/${safeName}`
        : null,
    externalUrl: resolvedUrl,
    externalProvider: resolvedProvider,
    externalLinkStatus: externalStatus,
    submittedAt: at,
    submittedBy: input.submittedBy ?? 'author_portal_preview',
    submissionNotes: input.submissionNotes.trim(),
    reviewStatus: 'submitted',
    assignedEditor: input.assignedEditor.trim() || 'Meera Nair (Lead Editor)',
    reviewNotes: '',
    isRevision,
    approvedAt: null,
    approvedBy: null,
    previewExcerpt:
      input.previewExcerpt?.trim() ||
      (input.method === 'external_link'
        ? `External HTTPS link via ${resolvedProvider ?? 'file-sharing service'} (not auto-fetched).`
        : `Local preview metadata only for ${safeName} (${resolvedFormat.toUpperCase()}) — private storage upload pending backend activation.`),
  };

  const nextState: AuthorSubmissionsState = {
    ...state,
    manuscripts: [created, ...state.manuscripts],
  };

  const automationEvent: AutomationEvent = {
    eventId: input.eventId ?? `evt-${isRevision ? 'rev-ms' : 'ms'}-${id}`,
    type: isRevision ? 'revised_manuscript_submitted' : 'manuscript_submitted',
    projectId: input.projectId,
    authorId: input.authorId,
    entityId: id,
    at,
    actor: created.submittedBy === 'editorial_team' ? 'Editorial Team' : 'Author Portal',
    assignee: created.assignedEditor,
    versionId: linkedVersionId,
    summary: `${isRevision ? 'Revised' : 'New'} manuscript v${versionNumber} (${safeName}) submitted for editorial review.`,
    autoApproveProhibited: true,
  };

  const dispatched = dispatchAutomationEvent(nextState, nextProjects, automationEvent, options);
  return {
    submissions: dispatched.submissions,
    projects: dispatched.projects,
    created,
  };
}

export function updateManuscriptExternalLinkStatus(
  state: AuthorSubmissionsState,
  projects: ProjectState,
  manuscriptId: string,
  status: ExternalLinkStatus,
  at: string,
  actor = 'Editorial Team',
): { submissions: AuthorSubmissionsState; projects: ProjectState } {
  const target = state.manuscripts.find((m) => m.id === manuscriptId);
  if (!target) throw new Error('Manuscript submission not found.');
  if (target.method !== 'external_link') {
    throw new Error('Link accessibility status applies only to external link submissions.');
  }

  const nextState: AuthorSubmissionsState = {
    ...state,
    manuscripts: state.manuscripts.map((m) =>
      m.id === manuscriptId ? { ...m, externalLinkStatus: status } : m,
    ),
  };

  if (status === 'requires_access' || status === 'broken') {
    const dispatched = dispatchAutomationEvent(nextState, projects, {
      eventId: `evt-link-access-${manuscriptId}-${status}`,
      type: 'external_link_inaccessible',
      projectId: target.projectId,
      authorId: target.authorId,
      entityId: manuscriptId,
      at,
      actor,
      summary: `External link for ${target.fileName} is marked "${status.replace('_', ' ')}". Author access request sent.`,
      autoApproveProhibited: true,
    });
    return { submissions: dispatched.submissions, projects: dispatched.projects };
  }

  return { submissions: nextState, projects };
}

export function assignManuscriptEditor(
  state: AuthorSubmissionsState,
  manuscriptId: string,
  assignee: string,
): AuthorSubmissionsState {
  const clean = assignee.trim();
  if (!clean) throw new Error('Select or enter an editorial assignee.');
  return {
    ...state,
    manuscripts: state.manuscripts.map((m) =>
      m.id === manuscriptId ? { ...m, assignedEditor: clean } : m,
    ),
  };
}

export function reviewManuscript(
  state: AuthorSubmissionsState,
  projects: ProjectState,
  input: {
    manuscriptId: string;
    decision: 'in_review' | 'revision_requested' | 'approved';
    reviewNotes: string;
    reviewer: string;
  },
  at: string,
  options?: { mode?: AppRuntimeMode },
): { submissions: AuthorSubmissionsState; projects: ProjectState } {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Reviewing preview manuscript submissions');
  }
  const target = state.manuscripts.find((m) => m.id === input.manuscriptId);
  if (!target) throw new Error('Manuscript submission not found.');

  if (
    input.decision === 'approved' &&
    target.method === 'external_link' &&
    (target.externalLinkStatus === 'requires_access' || target.externalLinkStatus === 'broken')
  ) {
    throw new Error('External link must be verified accessible before final manuscript approval.');
  }

  let nextProjects = projects;
  const project = projects.find((p) => p.id === target.projectId);

  if (input.decision === 'approved' && isProjectMutable(project)) {
    // Link and select as final manuscript in existing PPMS workflow
    let versionId = target.linkedVersionId;
    if (!versionId || currentVersion(project, 'manuscript', null)?.id !== versionId) {
      nextProjects = addVersion(
        nextProjects,
        project.id,
        { kind: 'manuscript', editionId: null, name: target.fileName },
        at,
      );
      const updated = nextProjects.find((p) => p.id === project.id);
      versionId = updated ? (currentVersion(updated, 'manuscript', null)?.id ?? null) : null;
    }
    if (versionId) {
      nextProjects = selectFinal(nextProjects, project.id, versionId, at);
    }
  }

  const nextState: AuthorSubmissionsState = {
    ...state,
    manuscripts: state.manuscripts.map((m) =>
      m.id === input.manuscriptId
        ? {
            ...m,
            reviewStatus: input.decision,
            reviewNotes: input.reviewNotes.trim() || m.reviewNotes,
            approvedAt: input.decision === 'approved' ? at : m.approvedAt,
            approvedBy: input.decision === 'approved' ? input.reviewer : m.approvedBy,
          }
        : m,
    ),
  };

  if (input.decision === 'revision_requested') {
    const dispatched = dispatchAutomationEvent(nextState, nextProjects, {
      eventId: `evt-rev-req-${target.id}-${at}`,
      type: 'revision_requested',
      projectId: target.projectId,
      authorId: target.authorId,
      entityId: target.id,
      at,
      actor: input.reviewer,
      summary: `Editorial revision requested for ${target.fileName}: ${input.reviewNotes.trim() || 'See editorial notes.'}`,
      autoApproveProhibited: true,
    });
    return { submissions: dispatched.submissions, projects: dispatched.projects };
  }

  if (input.decision === 'approved') {
    const dispatched = dispatchAutomationEvent(nextState, nextProjects, {
      eventId: `evt-ms-approved-${target.id}`,
      type: 'submission_approved',
      projectId: target.projectId,
      authorId: target.authorId,
      entityId: target.id,
      at,
      actor: input.reviewer,
      summary: `Manuscript ${target.fileName} (v${target.versionNumber}) manually approved by ${input.reviewer}.`,
      autoApproveProhibited: true,
    });
    return { submissions: dispatched.submissions, projects: dispatched.projects };
  }

  return { submissions: nextState, projects: nextProjects };
}

export interface UpsertCoverBriefInput {
  projectId: string;
  authorId: string;
  assignedDesigner: string;
  conceptDescription: string;
  preferredStyle: string;
  preferredColors: string;
  typographyPreferences: string;
  coverTitleRequirement: string;
  coverSubtitleRequirement: string;
  frontCoverInstructions: string;
  backCoverInstructions: string;
  additionalInstructions: string;
  actor?: string;
  eventId?: string;
}

export function upsertCoverDesignBrief(
  state: AuthorSubmissionsState,
  projects: ProjectState,
  input: UpsertCoverBriefInput,
  at: string,
): { submissions: AuthorSubmissionsState; projects: ProjectState; brief: CoverDesignBrief } {
  const existing = state.coverBriefs.find((b) => b.projectId === input.projectId);
  const actor = input.actor?.trim() || 'Author Portal (Preview)';

  if (!input.conceptDescription.trim()) {
    throw new Error('Enter a cover concept or design direction description.');
  }

  if (existing) {
    const nextVersion = existing.version + 1;
    const updated: CoverDesignBrief = {
      ...existing,
      version: nextVersion,
      status: 'submitted',
      assignedDesigner: input.assignedDesigner.trim() || existing.assignedDesigner,
      updatedAt: at,
      conceptDescription: input.conceptDescription.trim(),
      preferredStyle: input.preferredStyle.trim(),
      preferredColors: input.preferredColors.trim(),
      typographyPreferences: input.typographyPreferences.trim(),
      coverTitleRequirement: input.coverTitleRequirement.trim(),
      coverSubtitleRequirement: input.coverSubtitleRequirement.trim(),
      frontCoverInstructions: input.frontCoverInstructions.trim(),
      backCoverInstructions: input.backCoverInstructions.trim(),
      additionalInstructions: input.additionalInstructions.trim(),
      revisions: [
        ...existing.revisions,
        {
          version: nextVersion,
          at,
          actor,
          summary: `Cover brief updated (v${nextVersion}).`,
        },
      ],
    };

    const nextState: AuthorSubmissionsState = {
      ...state,
      coverBriefs: state.coverBriefs.map((b) => (b.id === existing.id ? updated : b)),
    };

    const dispatched = dispatchAutomationEvent(nextState, projects, {
      eventId: input.eventId ?? `evt-cbrief-update-${updated.id}-v${nextVersion}`,
      type: 'cover_brief_submitted',
      projectId: input.projectId,
      authorId: input.authorId,
      entityId: updated.id,
      at,
      actor,
      assignee: updated.assignedDesigner,
      summary: `Cover design brief updated to v${nextVersion} for project ${input.projectId}.`,
      autoApproveProhibited: true,
    });

    return { submissions: dispatched.submissions, projects: dispatched.projects, brief: updated };
  }

  const id = nextSeqId('CBRIEF', state.coverBriefs.map((b) => b.id));
  const created: CoverDesignBrief = {
    id,
    projectId: input.projectId,
    authorId: input.authorId,
    version: 1,
    status: 'submitted',
    assignedDesigner: input.assignedDesigner.trim() || 'Kabir Sen (Lead Cover Designer)',
    updatedAt: at,
    conceptDescription: input.conceptDescription.trim(),
    preferredStyle: input.preferredStyle.trim(),
    preferredColors: input.preferredColors.trim(),
    typographyPreferences: input.typographyPreferences.trim(),
    coverTitleRequirement: input.coverTitleRequirement.trim(),
    coverSubtitleRequirement: input.coverSubtitleRequirement.trim(),
    frontCoverInstructions: input.frontCoverInstructions.trim(),
    backCoverInstructions: input.backCoverInstructions.trim(),
    additionalInstructions: input.additionalInstructions.trim(),
    attachments: [],
    externalLinks: [],
    revisions: [
      {
        version: 1,
        at,
        actor,
        summary: 'Initial author cover design brief submitted.',
      },
    ],
    designerNotes: '',
    acknowledgedAt: null,
    acknowledgedBy: null,
  };

  const nextState: AuthorSubmissionsState = {
    ...state,
    coverBriefs: [created, ...state.coverBriefs],
  };

  const dispatched = dispatchAutomationEvent(nextState, projects, {
    eventId: input.eventId ?? `evt-cbrief-new-${id}`,
    type: 'cover_brief_submitted',
    projectId: input.projectId,
    authorId: input.authorId,
    entityId: id,
    at,
    actor,
    assignee: created.assignedDesigner,
    summary: `New author cover design brief (${id}) submitted for ${input.projectId}.`,
    autoApproveProhibited: true,
  });

  return { submissions: dispatched.submissions, projects: dispatched.projects, brief: created };
}

export function addCoverBriefAttachments(
  state: AuthorSubmissionsState,
  projects: ProjectState,
  briefId: string,
  files: { fileName: string; sizeBytes: number; caption?: string; previewDataUrl?: string | null }[],
  at: string,
  actor = 'Author Portal (Preview)',
): { submissions: AuthorSubmissionsState; projects: ProjectState; added: CoverBriefAttachment[] } {
  const brief = state.coverBriefs.find((b) => b.id === briefId);
  if (!brief) throw new Error('Cover design brief not found.');
  if (files.length === 0) throw new Error('Select at least one cover reference file.');

  const existingIds = brief.attachments.map((a) => a.id);
  const added: CoverBriefAttachment[] = [];

  for (const file of files) {
    const check = validateAuthorUploadFile(file.fileName, file.sizeBytes, 'cover_reference');
    if (
      !check.valid ||
      !check.normalizedExtension ||
      !isCoverReferenceFormat(check.normalizedExtension)
    ) {
      throw new Error(check.error ?? `Invalid cover reference file "${file.fileName}".`);
    }
    const attId = nextSeqId('CREF', [...existingIds, ...added.map((a) => a.id)]);
    added.push({
      id: attId,
      fileName: sanitizeFileName(file.fileName),
      format: check.normalizedExtension as CoverReferenceFormat,
      sizeBytes: file.sizeBytes,
      uploadedAt: at,
      caption: file.caption?.trim() || 'Author reference attachment (separate from final cover design files)',
      previewDataUrl: file.previewDataUrl ?? null,
      storagePath: `private/projects/${brief.projectId}/cover-brief/${sanitizeFileName(file.fileName)}`,
    });
  }

  const nextVersion = brief.version + 1;
  const nextState: AuthorSubmissionsState = {
    ...state,
    coverBriefs: state.coverBriefs.map((b) =>
      b.id === briefId
        ? {
            ...b,
            version: nextVersion,
            updatedAt: at,
            attachments: [...b.attachments, ...added],
            revisions: [
              ...b.revisions,
              {
                version: nextVersion,
                at,
                actor,
                summary: `Added ${added.length} cover reference file(s): ${added.map((a) => a.fileName).join(', ')}.`,
              },
            ],
          }
        : b,
    ),
  };

  const dispatched = dispatchAutomationEvent(nextState, projects, {
    eventId: `evt-cref-att-${briefId}-v${nextVersion}`,
    type: 'cover_references_updated',
    projectId: brief.projectId,
    authorId: brief.authorId,
    entityId: briefId,
    at,
    actor,
    assignee: brief.assignedDesigner,
    summary: `${added.length} cover reference attachment(s) added to brief ${briefId}.`,
    autoApproveProhibited: true,
  });

  return { submissions: dispatched.submissions, projects: dispatched.projects, added };
}

export function addCoverBriefExternalLink(
  state: AuthorSubmissionsState,
  projects: ProjectState,
  briefId: string,
  input: { label: string; url: string },
  at: string,
  actor = 'Author Portal (Preview)',
): { submissions: AuthorSubmissionsState; projects: ProjectState; link: CoverBriefExternalLink } {
  const brief = state.coverBriefs.find((b) => b.id === briefId);
  if (!brief) throw new Error('Cover design brief not found.');
  const check = validateExternalHttpsLink(input.url);
  if (!check.valid || !check.normalizedUrl) {
    throw new Error(check.error ?? 'Invalid external HTTPS reference link.');
  }
  const link: CoverBriefExternalLink = {
    id: nextSeqId('CLINK', brief.externalLinks.map((l) => l.id)),
    label: input.label.trim() || check.provider || 'External reference',
    url: check.normalizedUrl,
    provider: check.provider ?? 'External HTTPS link',
    status: 'unchecked',
    addedAt: at,
  };

  const nextVersion = brief.version + 1;
  const nextState: AuthorSubmissionsState = {
    ...state,
    coverBriefs: state.coverBriefs.map((b) =>
      b.id === briefId
        ? {
            ...b,
            version: nextVersion,
            updatedAt: at,
            externalLinks: [...b.externalLinks, link],
            revisions: [
              ...b.revisions,
              {
                version: nextVersion,
                at,
                actor,
                summary: `Added external reference link: ${link.label}.`,
              },
            ],
          }
        : b,
    ),
  };

  const dispatched = dispatchAutomationEvent(nextState, projects, {
    eventId: `evt-cref-link-${briefId}-v${nextVersion}`,
    type: 'cover_references_updated',
    projectId: brief.projectId,
    authorId: brief.authorId,
    entityId: briefId,
    at,
    actor,
    assignee: brief.assignedDesigner,
    summary: `External reference link "${link.label}" added to cover brief ${briefId}.`,
    autoApproveProhibited: true,
  });

  return { submissions: dispatched.submissions, projects: dispatched.projects, link };
}

export function reviewCoverBrief(
  state: AuthorSubmissionsState,
  projects: ProjectState,
  input: {
    briefId: string;
    action: 'acknowledge' | 'request_clarification';
    designerNotes: string;
    actor: string;
  },
  at: string,
): { submissions: AuthorSubmissionsState; projects: ProjectState } {
  const brief = state.coverBriefs.find((b) => b.id === input.briefId);
  if (!brief) throw new Error('Cover design brief not found.');

  const nextStatus = input.action === 'acknowledge' ? 'acknowledged' : 'clarification_requested';
  const nextVersion = brief.version + 1;
  const nextState: AuthorSubmissionsState = {
    ...state,
    coverBriefs: state.coverBriefs.map((b) =>
      b.id === input.briefId
        ? {
            ...b,
            version: nextVersion,
            status: nextStatus,
            updatedAt: at,
            designerNotes: input.designerNotes.trim() || b.designerNotes,
            acknowledgedAt: input.action === 'acknowledge' ? at : b.acknowledgedAt,
            acknowledgedBy: input.action === 'acknowledge' ? input.actor : b.acknowledgedBy,
            revisions: [
              ...b.revisions,
              {
                version: nextVersion,
                at,
                actor: input.actor,
                summary:
                  input.action === 'acknowledge'
                    ? `Brief acknowledged by ${input.actor}.`
                    : `Clarification requested: ${input.designerNotes.trim() || 'See notes.'}`,
              },
            ],
          }
        : b,
    ),
  };

  if (input.action === 'request_clarification') {
    const dispatched = dispatchAutomationEvent(nextState, projects, {
      eventId: `evt-cbrief-clarify-${brief.id}-v${nextVersion}`,
      type: 'revision_requested',
      projectId: brief.projectId,
      authorId: brief.authorId,
      entityId: brief.id,
      at,
      actor: input.actor,
      summary: `Cover brief clarification requested by ${input.actor}: ${input.designerNotes.trim() || 'Please clarify cover instructions.'}`,
      autoApproveProhibited: true,
    });
    return { submissions: dispatched.submissions, projects: dispatched.projects };
  }

  return { submissions: nextState, projects };
}

export function assignCoverBriefDesigner(
  state: AuthorSubmissionsState,
  briefId: string,
  designer: string,
): AuthorSubmissionsState {
  const clean = designer.trim();
  if (!clean) throw new Error('Select a designer.');
  return {
    ...state,
    coverBriefs: state.coverBriefs.map((b) =>
      b.id === briefId ? { ...b, assignedDesigner: clean } : b,
    ),
  };
}

export interface SubmitProfileUpdateInput {
  authorId: string;
  proposedPenName: string;
  proposedBio: string;
  proposedPublicIntro: string;
  proposedShowOnOurAuthors: boolean;
  photoAction: 'keep_existing' | 'upload_replacement' | 'remove_photo';
  photoFile?: {
    fileName: string;
    sizeBytes: number;
    dataUrl: string | null;
    crop: PhotoCropSpec;
  } | null;
  authorNote: string;
  assignedReviewer?: string;
  eventId?: string;
}

export function submitAuthorProfileUpdate(
  state: AuthorSubmissionsState,
  projects: ProjectState,
  input: SubmitProfileUpdateInput,
  at: string,
): { submissions: AuthorSubmissionsState; created: AuthorProfileUpdateRequest } {
  let photoFormat: ProfilePhotoFormat | null = null;
  let photoFileName: string | null = null;
  let photoSizeBytes: number | null = null;
  let photoUrl: string | null = null;
  let photoCrop: PhotoCropSpec | null = null;
  let imagePipeline: AuthorProfileUpdateRequest['imagePipeline'] = null;

  // Profile photo is strictly OPTIONAL — only validate if upload_replacement is chosen
  if (input.photoAction === 'upload_replacement') {
    if (!input.photoFile) {
      throw new Error('Select a JPG, PNG, or WebP photograph to upload, or choose Keep existing / Remove photo.');
    }
    const check = validateAuthorUploadFile(
      input.photoFile.fileName,
      input.photoFile.sizeBytes,
      'profile_photo',
    );
    if (
      !check.valid ||
      !check.normalizedExtension ||
      !isProfilePhotoFormat(check.normalizedExtension)
    ) {
      throw new Error(check.error ?? 'Invalid profile photograph.');
    }
    photoFormat = check.normalizedExtension;
    photoFileName = sanitizeFileName(input.photoFile.fileName);
    photoSizeBytes = input.photoFile.sizeBytes;
    photoUrl = input.photoFile.dataUrl;
    photoCrop = input.photoFile.crop;
    imagePipeline = {
      pipelineStatus: 'pending_backend_pipeline',
      sourceFileName: photoFileName,
      sourceSizeBytes: photoSizeBytes,
      sourceMimeType:
        photoFormat === 'png'
          ? 'image/png'
          : photoFormat === 'webp'
            ? 'image/webp'
            : photoFormat === 'avif'
              ? 'image/avif'
              : 'image/jpeg',
      targetFormat: 'webp',
      targetVariants: {
        thumbnail: { width: 160, height: 160 },
        profileCard: { width: 400, height: 400 },
        publicPortrait: { width: 800, height: 800 },
      },
      crop: photoCrop,
    };
  }

  const id = nextSeqId('PROF', state.profileUpdates.map((r) => r.id));
  const created: AuthorProfileUpdateRequest = {
    id,
    authorId: input.authorId,
    submittedAt: at,
    status: 'pending_review',
    assignedReviewer: input.assignedReviewer?.trim() || 'Ananya Roy (Editorial Ops)',
    proposedPenName: input.proposedPenName.trim(),
    proposedBio: input.proposedBio.trim(),
    proposedPublicIntro: input.proposedPublicIntro.trim(),
    proposedShowOnOurAuthors: input.proposedShowOnOurAuthors,
    photoAction: input.photoAction,
    proposedPhotoUrl: photoUrl,
    proposedPhotoFileName: photoFileName,
    proposedPhotoSizeBytes: photoSizeBytes,
    proposedPhotoFormat: photoFormat,
    photoCrop,
    imagePipeline,
    authorNote: input.authorNote.trim(),
    reviewerNote: '',
    reviewedAt: null,
    reviewedBy: null,
  };

  const historyEntry = {
    id: nextSeqId('PHIST', state.profileHistory.map((h) => h.id)),
    authorId: input.authorId,
    requestId: id,
    at,
    actor: 'Author Portal (Preview)',
    action: 'submitted' as const,
    summary:
      input.photoAction === 'upload_replacement'
        ? `Submitted profile update with optional photo (${photoFileName}).`
        : input.photoAction === 'remove_photo'
          ? 'Submitted profile update requesting photo removal.'
          : 'Submitted public bio/pen name profile update (no photo change).',
  };

  const nextState: AuthorSubmissionsState = {
    ...state,
    profileUpdates: [created, ...state.profileUpdates],
    profileHistory: [historyEntry, ...state.profileHistory],
  };

  const dispatched = dispatchAutomationEvent(nextState, projects, {
    eventId: input.eventId ?? `evt-prof-${id}`,
    type: 'profile_update_submitted',
    projectId: null,
    authorId: input.authorId,
    entityId: id,
    at,
    actor: 'Author Portal (Preview)',
    assignee: created.assignedReviewer,
    summary: `Author profile update request (${id}) queued for editorial review.`,
    autoApproveProhibited: true,
  });

  return { submissions: dispatched.submissions, created };
}

/**
 * Extracts ONLY approved public editorial fields eligible for future Main 30 / Bookstore sync.
 * Explicitly excludes email, phone, city, portalEmail, bankDetails, and internal notes.
 */
export function extractPublicAuthorSyncPayload(
  author: Author,
  approvedRequest?: AuthorProfileUpdateRequest | null,
): PublicAuthorSyncPayload {
  const photo =
    approvedRequest?.photoAction === 'remove_photo'
      ? null
      : approvedRequest?.photoAction === 'upload_replacement'
        ? (approvedRequest.proposedPhotoUrl ?? author.photo ?? null)
        : (author.photo ?? null);
  return {
    authorId: author.id,
    name: author.name,
    penName: approvedRequest ? approvedRequest.proposedPenName : (author.penName ?? ''),
    bio: approvedRequest ? approvedRequest.proposedBio : (author.bio ?? ''),
    publicIntro: approvedRequest ? approvedRequest.proposedPublicIntro : (author.testimonial ?? ''),
    photo,
    showOnOurAuthors: approvedRequest
      ? approvedRequest.proposedShowOnOurAuthors
      : Boolean(author.showOnOurAuthors),
    syncedFieldsOnly: true,
  };
}

export function reviewAuthorProfileUpdate(
  state: AuthorSubmissionsState,
  crm: CrmState,
  projects: ProjectState,
  input: {
    requestId: string;
    decision: 'approved' | 'rejected' | 'changes_requested';
    reviewerNote: string;
    reviewer: string;
  },
  at: string,
  options?: { mode?: AppRuntimeMode },
): {
  submissions: AuthorSubmissionsState;
  crm: CrmState;
  publicSyncPayload: PublicAuthorSyncPayload | null;
} {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Reviewing author profile updates');
  }
  const req = state.profileUpdates.find((r) => r.id === input.requestId);
  if (!req) throw new Error('Profile update request not found.');
  const author = crm.authors.find((a) => a.id === req.authorId);
  if (!author) throw new Error('Author record not found.');

  let nextCrm = crm;
  let publicSyncPayload: PublicAuthorSyncPayload | null = null;

  if (input.decision === 'approved') {
    publicSyncPayload = extractPublicAuthorSyncPayload(author, req);
    nextCrm = {
      ...crm,
      authors: crm.authors.map((a) =>
        a.id === author.id
          ? {
              ...a,
              penName: publicSyncPayload!.penName || undefined,
              bio: publicSyncPayload!.bio || undefined,
              testimonial: publicSyncPayload!.publicIntro || undefined,
              photo: publicSyncPayload!.photo || undefined,
              showOnOurAuthors: publicSyncPayload!.showOnOurAuthors,
            }
          : a,
      ),
    };
  }

  const historyEntry = {
    id: nextSeqId('PHIST', state.profileHistory.map((h) => h.id)),
    authorId: req.authorId,
    requestId: req.id,
    at,
    actor: input.reviewer,
    action: input.decision,
    summary:
      input.decision === 'approved'
        ? `Approved public profile update (${req.id}). Private bank & contact records remained untouched.`
        : input.decision === 'rejected'
          ? `Rejected profile update (${req.id}): ${input.reviewerNote.trim() || 'No note provided.'}`
          : `Requested changes on profile update (${req.id}): ${input.reviewerNote.trim() || 'Please revise.'}`,
  };

  let nextState: AuthorSubmissionsState = {
    ...state,
    profileUpdates: state.profileUpdates.map((r) =>
      r.id === req.id
        ? {
            ...r,
            status: input.decision,
            reviewerNote: input.reviewerNote.trim() || r.reviewerNote,
            reviewedAt: at,
            reviewedBy: input.reviewer,
          }
        : r,
    ),
    profileHistory: [historyEntry, ...state.profileHistory],
  };

  if (input.decision === 'changes_requested') {
    nextState = dispatchAutomationEvent(nextState, projects, {
      eventId: `evt-prof-changes-${req.id}-${at}`,
      type: 'revision_requested',
      projectId: null,
      authorId: req.authorId,
      entityId: req.id,
      at,
      actor: input.reviewer,
      summary: `Changes requested on author profile update (${req.id}): ${input.reviewerNote.trim() || 'See editorial feedback.'}`,
      autoApproveProhibited: true,
    }).submissions;
  } else if (input.decision === 'approved') {
    nextState = dispatchAutomationEvent(nextState, projects, {
      eventId: `evt-prof-approved-${req.id}`,
      type: 'submission_approved',
      projectId: null,
      authorId: req.authorId,
      entityId: req.id,
      at,
      actor: input.reviewer,
      summary: `Approved public profile updates for ${author.name}. Ready for future Main 30 / Bookstore sync.`,
      autoApproveProhibited: true,
    }).submissions;
  }

  return { submissions: nextState, crm: nextCrm, publicSyncPayload };
}

export function postProjectMessage(
  state: AuthorSubmissionsState,
  input: {
    projectId: string;
    authorId: string;
    channel: DiscussionChannel;
    visibility: MessageVisibility;
    senderRole: 'admin_team' | 'author';
    senderName: string;
    body: string;
    externalLinkUrl?: string;
    externalLinkLabel?: string;
    attachment?: { fileName: string; sizeBytes: number } | null;
  },
  at: string,
): { submissions: AuthorSubmissionsState; created: ProjectDiscussionMessage } {
  const cleanBody = input.body.trim();
  if (!cleanBody) {
    throw new Error('Enter a message before posting.');
  }

  // Authors can never post internal-only team notes
  const enforcedVisibility: MessageVisibility =
    input.senderRole === 'author' ? 'author_visible' : input.visibility;

  const references: MessageReference[] = [];
  if (input.externalLinkUrl?.trim()) {
    const check = validateExternalHttpsLink(input.externalLinkUrl);
    if (!check.valid || !check.normalizedUrl) {
      throw new Error(check.error ?? 'Invalid external HTTPS reference link.');
    }
    references.push({
      id: `REF-${Date.now()}-L`,
      kind: 'external_link',
      label: input.externalLinkLabel?.trim() || check.provider || 'External HTTPS link',
      url: check.normalizedUrl,
      sizeBytes: null,
    });
  }

  if (input.attachment) {
    const check = validateAuthorUploadFile(
      input.attachment.fileName,
      input.attachment.sizeBytes,
      'cover_reference',
    );
    const msCheck = validateAuthorUploadFile(
      input.attachment.fileName,
      input.attachment.sizeBytes,
      'manuscript',
    );
    if (!check.valid && !msCheck.valid) {
      throw new Error(msCheck.error ?? check.error ?? 'Invalid attachment.');
    }
    references.push({
      id: `REF-${Date.now()}-A`,
      kind: 'attachment',
      label: sanitizeFileName(input.attachment.fileName),
      url: null,
      sizeBytes: input.attachment.sizeBytes,
    });
  }

  const created: ProjectDiscussionMessage = {
    id: nextSeqId('MSG', state.discussions.map((m) => m.id)),
    projectId: input.projectId,
    authorId: input.authorId,
    channel: input.channel,
    visibility: enforcedVisibility,
    senderRole: input.senderRole,
    senderName: input.senderName.trim() || (input.senderRole === 'author' ? 'Author' : 'Editorial Team'),
    body: cleanBody,
    references,
    createdAt: at,
    unreadByAdmin: input.senderRole === 'author',
  };

  return {
    submissions: {
      ...state,
      discussions: [...state.discussions, created],
    },
    created,
  };
}

/**
 * Strictly filters messages for any future Author Portal projection so internal team notes never leak.
 */
export function getAuthorVisibleMessages(
  messages: ProjectDiscussionMessage[],
  projectId: string,
): ProjectDiscussionMessage[] {
  return messages.filter(
    (m) => m.projectId === projectId && m.visibility === 'author_visible',
  );
}

export function markProjectMessagesRead(
  state: AuthorSubmissionsState,
  projectId: string,
): AuthorSubmissionsState {
  return {
    ...state,
    discussions: state.discussions.map((m) =>
      m.projectId === projectId ? { ...m, unreadByAdmin: false } : m,
    ),
  };
}

export function markNotificationRead(
  state: AuthorSubmissionsState,
  notificationId: string,
): AuthorSubmissionsState {
  return {
    ...state,
    notifications: state.notifications.map((n) =>
      n.id === notificationId ? { ...n, read: true } : n,
    ),
  };
}

export function assignQueueItem(
  state: AuthorSubmissionsState,
  item: CentralSubmissionQueueItem,
  assignee: string,
): AuthorSubmissionsState {
  const clean = assignee.trim();
  if (!clean) return state;

  if (
    item.category === 'new_manuscript' ||
    item.category === 'revised_manuscript' ||
    item.category === 'external_link_access'
  ) {
    return {
      ...state,
      manuscripts: state.manuscripts.map((m) =>
        m.id === item.sourceEntityId ? { ...m, assignedEditor: clean } : m,
      ),
      queueAssignees: { ...state.queueAssignees, [item.id]: clean },
    };
  }

  if (item.category === 'cover_brief' || item.category === 'cover_references') {
    return {
      ...state,
      coverBriefs: state.coverBriefs.map((b) =>
        b.id === item.sourceEntityId ? { ...b, assignedDesigner: clean } : b,
      ),
      queueAssignees: { ...state.queueAssignees, [item.id]: clean },
    };
  }

  if (item.category === 'profile_update') {
    return {
      ...state,
      profileUpdates: state.profileUpdates.map((r) =>
        r.id === item.sourceEntityId ? { ...r, assignedReviewer: clean } : r,
      ),
      queueAssignees: { ...state.queueAssignees, [item.id]: clean },
    };
  }

  return {
    ...state,
    queueAssignees: { ...state.queueAssignees, [item.id]: clean },
  };
}

/**
 * Projects all 7 required Central Submission Queue categories from authoritative submission records.
 */
export function deriveCentralSubmissionQueue(
  state: AuthorSubmissionsState,
  authors: Author[],
  projects: ProjectState,
): CentralSubmissionQueueItem[] {
  const authorName = (id: string) => authors.find((a) => a.id === id)?.name ?? id;
  const projectTitle = (id: string | null) =>
    id ? (projects.find((p) => p.id === id)?.title ?? id) : null;

  const items: CentralSubmissionQueueItem[] = [];

  for (const ms of state.manuscripts) {
    if (ms.reviewStatus === 'approved') continue;

    // 1. External links requiring access
    if (
      ms.method === 'external_link' &&
      (ms.externalLinkStatus === 'requires_access' || ms.externalLinkStatus === 'broken')
    ) {
      items.push({
        id: `Q-LINK-${ms.id}`,
        category: 'external_link_access',
        title: `Access required: ${ms.fileName}`,
        subtitle: `${ms.externalProvider ?? 'External HTTPS'} link marked ${ms.externalLinkStatus.replace('_', ' ')}`,
        authorId: ms.authorId,
        authorName: authorName(ms.authorId),
        projectId: ms.projectId,
        projectTitle: projectTitle(ms.projectId),
        assignee: state.queueAssignees[`Q-LINK-${ms.id}`] ?? ms.assignedEditor,
        status: 'access_required',
        priority: 'high',
        submittedAt: ms.submittedAt,
        sourceEntityId: ms.id,
        deepLink: `#/projects/${encodeURIComponent(ms.projectId)}/files`,
      });
    }

    // 2. Pending author responses (revision requested) vs New / Revised manuscript submissions
    if (ms.reviewStatus === 'revision_requested') {
      items.push({
        id: `Q-RESP-MS-${ms.id}`,
        category: 'pending_author_response',
        title: `Awaiting revised manuscript: ${ms.fileName}`,
        subtitle: ms.reviewNotes || 'Editorial revision requested',
        authorId: ms.authorId,
        authorName: authorName(ms.authorId),
        projectId: ms.projectId,
        projectTitle: projectTitle(ms.projectId),
        assignee: ms.assignedEditor,
        status: 'awaiting_author',
        priority: 'normal',
        submittedAt: ms.submittedAt,
        sourceEntityId: ms.id,
        deepLink: `#/projects/${encodeURIComponent(ms.projectId)}/files`,
      });
    } else {
      items.push({
        id: `Q-MS-${ms.id}`,
        category: ms.isRevision ? 'revised_manuscript' : 'new_manuscript',
        title: `${ms.isRevision ? 'Revised' : 'New'} manuscript v${ms.versionNumber} · ${ms.fileName}`,
        subtitle:
          ms.method === 'external_link'
            ? `${ms.externalProvider ?? 'External HTTPS'} · ${ms.format.toUpperCase()}`
            : `Direct upload · ${ms.format.toUpperCase()}`,
        authorId: ms.authorId,
        authorName: authorName(ms.authorId),
        projectId: ms.projectId,
        projectTitle: projectTitle(ms.projectId),
        assignee: ms.assignedEditor,
        status: ms.reviewStatus === 'in_review' ? 'in_review' : 'needs_review',
        priority: ms.isRevision ? 'high' : 'normal',
        submittedAt: ms.submittedAt,
        sourceEntityId: ms.id,
        deepLink: `#/projects/${encodeURIComponent(ms.projectId)}/files`,
      });
    }
  }

  // 3. Cover design briefs & cover reference attachments
  for (const brief of state.coverBriefs) {
    if (brief.status === 'submitted') {
      items.push({
        id: `Q-CBRIEF-${brief.id}`,
        category: 'cover_brief',
        title: `Cover brief v${brief.version} · ${brief.coverTitleRequirement || projectTitle(brief.projectId) || brief.projectId}`,
        subtitle: brief.preferredStyle || brief.conceptDescription.slice(0, 72),
        authorId: brief.authorId,
        authorName: authorName(brief.authorId),
        projectId: brief.projectId,
        projectTitle: projectTitle(brief.projectId),
        assignee: brief.assignedDesigner,
        status: 'needs_review',
        priority: 'normal',
        submittedAt: brief.updatedAt,
        sourceEntityId: brief.id,
        deepLink: `#/projects/${encodeURIComponent(brief.projectId)}/proofs`,
      });
    } else if (brief.status === 'clarification_requested') {
      items.push({
        id: `Q-RESP-CB-${brief.id}`,
        category: 'pending_author_response',
        title: `Cover brief clarification pending · ${projectTitle(brief.projectId) ?? brief.projectId}`,
        subtitle: brief.designerNotes || 'Awaiting author response on cover instructions',
        authorId: brief.authorId,
        authorName: authorName(brief.authorId),
        projectId: brief.projectId,
        projectTitle: projectTitle(brief.projectId),
        assignee: brief.assignedDesigner,
        status: 'awaiting_author',
        priority: 'normal',
        submittedAt: brief.updatedAt,
        sourceEntityId: brief.id,
        deepLink: `#/projects/${encodeURIComponent(brief.projectId)}/proofs`,
      });
    }

    if (brief.attachments.length > 0 && brief.status !== 'acknowledged') {
      items.push({
        id: `Q-CREF-${brief.id}`,
        category: 'cover_references',
        title: `${brief.attachments.length} cover reference attachment(s)`,
        subtitle: brief.attachments.map((a) => a.fileName).join(', '),
        authorId: brief.authorId,
        authorName: authorName(brief.authorId),
        projectId: brief.projectId,
        projectTitle: projectTitle(brief.projectId),
        assignee: brief.assignedDesigner,
        status: 'needs_review',
        priority: 'normal',
        submittedAt: brief.attachments.at(-1)?.uploadedAt ?? brief.updatedAt,
        sourceEntityId: brief.id,
        deepLink: `#/projects/${encodeURIComponent(brief.projectId)}/proofs`,
      });
    }
  }

  // 4. Author profile update requests
  for (const req of state.profileUpdates) {
    if (req.status === 'approved' || req.status === 'rejected') continue;
    items.push({
      id: `Q-PROF-${req.id}`,
      category: req.status === 'changes_requested' ? 'pending_author_response' : 'profile_update',
      title:
        req.status === 'changes_requested'
          ? `Profile update changes pending · ${authorName(req.authorId)}`
          : `Author profile update · ${authorName(req.authorId)}`,
      subtitle:
        req.photoAction === 'upload_replacement'
          ? `Public bio + optional portrait (${req.proposedPhotoFileName ?? 'image'})`
          : 'Public pen name, biography & visibility update',
      authorId: req.authorId,
      authorName: authorName(req.authorId),
      projectId: null,
      projectTitle: null,
      assignee: req.assignedReviewer,
      status: req.status === 'changes_requested' ? 'awaiting_author' : 'needs_review',
      priority: 'normal',
      submittedAt: req.submittedAt,
      sourceEntityId: req.id,
      deepLink: `#/authors/${encodeURIComponent(req.authorId)}`,
    });
  }

  return items.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
}
