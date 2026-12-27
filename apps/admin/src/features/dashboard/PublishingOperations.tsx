import { AstralinkLoader } from '../../../../main/src/components/common/AstralinkLoader';
import {useEffect, useState} from 'react';
import {Button, Section, Status} from '@/design-system';
import type {OperationalTask, OperationsDashboard, PublishingOperationsAdapter} from '../../backend/publishingOperations';

export default function PublishingOperations({api,submissionsOnly=false,openProject}:{
  api:PublishingOperationsAdapter; submissionsOnly?:boolean; openProject:(id:string,tab:string)=>void;
}) {
  const [data,setData] = useState<OperationsDashboard|null>(null);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [refresh,setRefresh] = useState(0);
  useEffect(()=>{
    let current=true;
    if (!api.configured) return;
    setLoading(true);setError('');
    api.dashboard().then(result=>{if(current){setData(result);setLoading(false);}},failure=>{
      if(current){setError(failure.message);setData(null);setLoading(false);}
    });
    return ()=>{current=false;};
  },[api,refresh]);
  const title=submissionsOnly?'Author submissions':'Publishing operations';
  function taskRow(task:OperationalTask) {
    const tab=task.sourceKind==='cover_brief' || task.kind==='author_proof' ? 'proofs' :
      task.sourceKind==='milestone' ? 'tasks' : 'files';
    return <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-1">
      <button className="text-left underline" onClick={()=>openProject(task.projectId,tab)}>
        {task.sourceKind==='milestone' ? task.kind.replaceAll('_',' ') : task.sourceKind.replaceAll('_',' ')} · {task.projectId}
      </button>
      <span>{task.assignee || 'Unassigned'} · {new Date(task.due).toLocaleDateString()}</span>
      <Status label={task.state.replaceAll('_',' ')} tone={task.priority==='high'?'warning':'neutral'}/>
    </li>;
  }
  return <Section title={title} action={api.configured && <Button variant="secondary" size="sm" disabled={loading}
    onClick={()=>setRefresh(n=>n+1)}>Refresh</Button>}>
    {!api.configured ? <p>Publishing operations unavailable.</p> : error ? <p role="alert">{error}</p> :
      loading ? <AstralinkLoader label="Loading publishing operations…" /> : data && <div className="space-y-4">
        {data.truncated && <p>Showing up to 50 records per status.</p>}
        {!submissionsOnly && <div className="flex flex-wrap gap-3">
          <Status label={data.activeProjects.length+' active projects'}/>
          <Status label={data.pendingManuscripts.length+' pending manuscripts'}/>
          <Status label={data.pendingAuthorApprovals.length+' author approvals'}/>
          <Status label={data.overdue.length+' overdue tasks'} tone={data.overdue.length?'warning':'neutral'}/>
        </div>}
        {(submissionsOnly ? [['Awaiting review',data.reviewQueue],['Pending manuscripts',data.pendingManuscripts]] as const :
          [['Overdue tasks',data.overdue],['Upcoming tasks',data.upcoming],['Awaiting review',data.reviewQueue],
            ['Pending author approval',data.pendingAuthorApprovals]] as const).map(([label,tasks])=><details key={label} open={submissionsOnly}>
          <summary>{label} ({tasks.length})</summary>
          {tasks.length ? <ul className="mt-2 space-y-2">{tasks.map(taskRow)}</ul> : <p>No items.</p>}
        </details>)}
        {!submissionsOnly && <>
          {([['Projects requiring intervention',data.intervention],['Upcoming project deadlines',data.deadlines],
            ['Active publishing projects',data.activeProjects]] as const).map(([label,projects])=><details key={label}>
            <summary>{label} ({projects.length})</summary>
            {projects.length ? <ul className="mt-2 space-y-2">{projects.map(project=><li key={project.id}>
              <button className="text-left underline" onClick={()=>openProject(project.id,'tasks')}>{project.title}</button>
              <span> · {project.progress}%{project.target?' · '+project.target:''}</span>
            </li>)}</ul> : <p>No projects.</p>}
          </details>)}
          <details><summary>Coordinator workload</summary><ul className="mt-2 space-y-1">
            {data.coordinatorWorkload.map(row=><li key={row.uid}>{row.uid} · {row.projects} projects</li>)}
          </ul></details>
        </>}
      </div>}
  </Section>;
}
