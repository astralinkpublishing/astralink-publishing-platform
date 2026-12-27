import { useMemo, useState } from 'react';
import type { AgreementState } from '../agreements/agreementModel';
import type { OpsState } from '../books/distributionModel';
import type { ProjectState } from '../projects/projectModel';
import WorkflowBattery from '../workflow/WorkflowBattery';
import { authorPublishingProgress } from './authorPublishingProgress';
import AuthorProcessStrip from '../workflow/AuthorProcessStrip';
import type { Author } from './crmModel';

type Props = {
  author: Author;
  projects: ProjectState;
  agreements: AgreementState;
  ops: OpsState;
  demo: boolean;
};

export default function AuthorJourneyBar({ author, projects, agreements, ops, demo }: Props) {
  const [selected, select] = useState('');
  const { books, profile, progress } = useMemo(
    () => authorPublishingProgress(author, projects, agreements, ops, demo),
    [author, projects, agreements, ops, demo],
  );
  const active = books.find((book) => book.project.id === selected) ?? books[0];

  return (
    <>
      <section className="workflow-strip" aria-label="Overall author progress">
        <header className="workflow-heading">
          <h3>Overall author progress</h3>
          <span className="tabular-nums">
            {progress.completed} of {progress.total} required · {progress.percent}%
            {progress.blocked > 0 ? ` · ${progress.blocked} blocked` : ''}
          </span>
        </header>
        <WorkflowBattery
          label="Overall author progress"
          percent={progress.percent}
          completed={progress.completed}
          total={progress.total}
          blocked={progress.blocked}
          statusLabel={progress.blocked > 0 ? `${progress.blocked} blocked` : undefined}
        />
        <div className="workflow-actions">
          {active && (
            <label className="project-field">
              Publishing project
              <select value={active.project.id} onChange={(event) => select(event.target.value)}>
                {books.map(({ project, progress: bookProgress }) => (
                  <option key={project.id} value={project.id}>
                    {project.title} · {bookProgress.percent}%
                  </option>
                ))}
              </select>
            </label>
          )}
          <a
            className="secondary-button"
            href={'#/projects/new/' + encodeURIComponent(author.id)}
          >
            New publishing project
          </a>
          {active && (
            <a className="text-link" href={'#/projects/' + encodeURIComponent(active.project.id)}>
              Open project
            </a>
          )}
        </div>
      </section>
      <AuthorProcessStrip
        label="Author onboarding"
        milestones={[{ id: 'profile', label: 'Profile', steps: profile }]}
      />
      {active && <AuthorProcessStrip label="Project milestones" milestones={active.journey} />}
    </>
  );
}
