import {assertAuthorized} from '../foundation/auth.mjs';

export async function readOperationsDashboard(db, actor, clock = () => new Date()) {
  assertAuthorized(actor,'publishing_request:assign');
  const now = new Date(clock());
  const end = new Date(now.getTime() + 7 * 86_400_000).toISOString();
  const at = now.toISOString();
  const query = (path, filters, sort = '__name__', range = {}) =>
    db.query(path,{filters,sort,direction:'asc',range,limit:51});
  const states = ['pending','in_progress','awaiting_author'];
  const [active, intervention, deadlines, ...tasks] = await Promise.all([
    query('projects',{state:'active'}),
    query('projects',{state:'active',needsIntervention:true}),
    query('projects',{state:'active'},'target',{gte:at.slice(0,10),lte:end.slice(0,10)}),
    ...states.map(state=>query('publishing_tasks',{state},'due')),
    ...states.map(state=>query('publishing_tasks',{state},'due',{lt:at})),
    ...states.map(state=>query('publishing_tasks',{state},'due',{gte:at,lte:end})),
  ]);
  const taskProjection = ({id,projectId,kind,sourceKind,sourceId,due,state,priority,assignee}) =>
    ({id,projectId,kind,sourceKind,sourceId,due,state,priority,assignee});
  const projectProjection = ({id,title,target,stage,progress,coordinatorUid}) =>
    ({id,title,target,stage,progress:progress ?? 0,coordinatorUid:coordinatorUid ?? null});
  const work = group => group.flatMap(list=>list.slice(0,50)).map(taskProjection);
  const open = work(tasks.slice(0,3));
  const activeProjects = active.slice(0,50).map(projectProjection);
  const counts = new Map();
  for (const project of activeProjects) {
    const name = project.coordinatorUid || 'Unassigned';
    counts.set(name,(counts.get(name) ?? 0) + 1);
  }
  return {
    asOf:at,truncated:[active,intervention,deadlines,...tasks].some(rows=>rows.length>50),
    activeProjects, intervention:intervention.slice(0,50).map(projectProjection),
    deadlines:deadlines.slice(0,50).map(projectProjection),
    pendingManuscripts:open.filter(row=>row.sourceKind==='manuscript'),
    reviewQueue:open.filter(row=>row.sourceKind!=='milestone' && row.state!=='awaiting_author'),
    pendingAuthorApprovals:open.filter(row=>row.kind==='author_proof' && row.state==='awaiting_author'),
    overdue:work(tasks.slice(3,6)), upcoming:work(tasks.slice(6,9)), open,
    coordinatorWorkload:[...counts].map(([uid,projects])=>({uid,projects})),
  };
}
