type Step = {id:string; state?:string; status?:string; actionRequired?:boolean};
const names:Record<string,string> = {
  manuscript_review:'Manuscript review', editing:'Editing', proofreading:'Proofreading',
  interior_layout:'Page layout', cover_design:'Cover design', author_proof:'Final proof',
  final_files:'Final files', print_readiness:'Print readiness', publication_readiness:'Publication readiness',
};

/** Author-facing PPMS snapshot. Ready for release does not mean published. */
export function authorMilestoneProgress(steps: readonly Step[] | undefined) {
  const rows = (steps ?? []).filter(step => step && Object.hasOwn(names,step.id))
    .filter(step => (step.state || step.status) !== 'not_required')
    .map(step => {
      const state = step.state || step.status;
      const done = ['approved','completed','done'].includes(state ?? '');
      const review = !done && step.id === 'author_proof' && (state === 'awaiting_author' || step.actionRequired === true);
      const label = done ? 'Complete' : review ? 'Your approval needed' :
        state === 'changes_requested' ? 'Revisions requested' : 'Pending';
      return {id:step.id, title:names[step.id], done, review, label};
    });
  const next = rows.find(row => row.review) ?? rows.find(row => !row.done);
  const completed = rows.filter(row => row.done).length;
  return {rows, completed, review: Boolean(next?.review),
    summary: !rows.length ? '' : next ? next.title + ' · ' + next.label : 'Production checklist complete'};
}
