import {it,expect} from 'vitest';
import {authorMilestoneProgress} from '../../src/lib/authorMilestoneProgress';

it('prioritises a final proof over pending design tasks and ignores skipped stages',()=>{
  const result = authorMilestoneProgress([
    {id:'editing',state:'approved'}, {id:'cover_design',state:'pending'},
    {id:'print_readiness',state:'not_required'}, {id:'author_proof',state:'awaiting_author'},
  ]);
  expect(result.completed).toBe(1);
  expect(result.rows).toHaveLength(3);
  expect(result.review).toBe(true);
  expect(result.summary).toContain('Final proof');
});
it('does not infer publication from production readiness or a missing checklist',()=>{
  expect(authorMilestoneProgress(undefined).summary).toBe('');
  expect(authorMilestoneProgress([{id:'publication_readiness',state:'approved'}]).summary).toBe('Production checklist complete');
  expect(authorMilestoneProgress([{id:'author_proof',state:'approved',actionRequired:true}]).review).toBe(false);
});
