import type { AgreementState } from '../agreements/agreementModel';
import type { OpsState } from '../books/distributionModel';
import type { ProjectState } from '../projects/projectModel';
import { publishingJourney, workflowProgress } from '../projects/publishingJourney';
import type { Author } from './crmModel';

export function authorPublishingProgress(
  author: Author,
  projects: ProjectState,
  agreements: AgreementState,
  ops: OpsState,
  demo: boolean,
) {
  const authorUrl = '#/authors/' + encodeURIComponent(author.id);
  const profile = [
    { id: 'profile-name', label: 'Record author identity', done: Boolean(author.name.trim()), href: authorUrl },
    { id: 'profile-portal', label: 'Record Author Portal email', done: Boolean(author.portalEmail?.trim()), href: authorUrl },
  ];
  const books = projects.filter(project => project.authorId === author.id).map(project => {
    const journey = publishingJourney(project, agreements, ops, demo);
    const steps = journey.flatMap(milestone => milestone.steps);
    return { project, journey, steps, progress: workflowProgress(steps) };
  });
  return { profile, books, progress: workflowProgress([...profile, ...books.flatMap(book => book.steps)]) };
}
