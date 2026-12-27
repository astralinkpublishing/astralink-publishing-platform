import { AstralinkLoader } from '../../../../main/src/components/common/AstralinkLoader';
import {useEffect, useRef, useState} from 'react';
import type {FormEvent} from 'react';
import {Button, Input, Section, Status} from '@/design-system';
import type {PrivateFile, PublishingOperationsAdapter, FileCategory} from '../../backend/publishingOperations';
import type {Project, WorkflowMilestone, WorkflowMilestoneId} from './projectModel';

const stages: Record<WorkflowMilestoneId,string> = {
  manuscript_review:'Manuscript review',editing:'Editing',proofreading:'Proofreading',
  interior_layout:'Interior typesetting',cover_design:'Cover design',author_proof:'Author proof',
  final_files:'Final files',print_readiness:'Printing readiness',publication_readiness:'Publication readiness',
};
const dependencies:Partial<Record<WorkflowMilestoneId,WorkflowMilestoneId[]>> = {
  editing:['manuscript_review'],proofreading:['editing'],interior_layout:['proofreading'],cover_design:['manuscript_review'],
  author_proof:['interior_layout','cover_design'],final_files:['author_proof'],
  print_readiness:['final_files'],publication_readiness:['final_files'],
};
function rows(project:Project): (WorkflowMilestone & {id:WorkflowMilestoneId})[] {
  const milestones=project.milestones;
  return Array.isArray(milestones) ? milestones :
    (Object.keys(stages) as WorkflowMilestoneId[]).map(id=>({id,state:'pending',at:null,fileId:null,...milestones?.[id]} satisfies WorkflowMilestone & {id:WorkflowMilestoneId}));
}

export function ProjectMilestones({project}:{project:Project}) {
  return <Section title="Publishing milestones">
    <ul className="space-y-2">{rows(project).map(step=><li key={step.id} className="flex items-center justify-between gap-2">
      <span>{stages[step.id]}</span><Status label={step.state.replaceAll('_',' ')} tone={step.state==='approved'?'success':'neutral'}/>
    </li>)}</ul>
  </Section>;
}

export function AuthorProjectProof({api,project,onChange}:{api:PublishingOperationsAdapter;project:Project;onChange?:()=>void}) {
  const proof = rows(project).find(step=>step.id==='author_proof');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [feedback,setFeedback] = useState('');
  if (!api.configured) return <Section title="Author proofs"><p>Proof service unavailable.</p></Section>;
  async function run(work:()=>Promise<void>) {
    setBusy(true);setError('');
    try {await work();}
    catch (failure) {setError(failure instanceof Error?failure.message:'Unable to complete the action.');}
    finally {setBusy(false);}
  }
  const designs=rows(project).filter(step=>['cover_design','interior_layout'].includes(step.id)&&step.fileId);
  return <Section title="Author proofs">
    <div className="space-y-3">
      {error && <p role="alert">{error}</p>}
      {designs.map(design=><Button key={design.id} variant="secondary" disabled={busy}
        onClick={()=>void run(()=>api.download(project.id,design.fileId!,stages[design.id]))}>Download {stages[design.id]}</Button>)}
      {proof?.fileId ? <Button variant="secondary" disabled={busy}
        onClick={()=>void run(()=>api.download(project.id,proof.fileId!,'Author proof'))}>Download current proof</Button> : <p>No proof has been shared yet.</p>}
      {proof?.state==='awaiting_author' && <div className="space-y-2">
        <textarea className="block w-full rounded border p-2" value={feedback} onChange={e=>setFeedback(e.target.value)} aria-label="Proof feedback" placeholder="Proof feedback"/>
        <div className="flex flex-wrap gap-2">
          {(['approved','changes_requested'] as const).map(decision=><Button key={decision} disabled={busy||(decision==='changes_requested'&&!feedback.trim())}
            onClick={()=>void run(async()=>{
              await api.updateProject(project.id,'advance',{milestone:'author_proof',expectedRevision:project.workflowRevision,
                decision,fileId:proof.fileId,authorFeedback:feedback},crypto.randomUUID());
              setFeedback('');onChange?.();
            })}>{decision==='approved'?'Approve current proof':'Request changes'}</Button>)}
        </div>
      </div>}
      {proof?.feedback && <p className="whitespace-pre-wrap">{proof.feedback}</p>}
    </div>
  </Section>;
}

type ProductionScope='all'|'files'|'editing'|'proofreading'|'cover_design'|'interior_layout'|'author_proof'|'quality';
const scopeMilestones:Record<ProductionScope,WorkflowMilestoneId[]> = {
  all:['editing','proofreading','interior_layout','cover_design','author_proof','final_files','print_readiness','publication_readiness'],
  files:[],editing:['editing'],proofreading:['proofreading'],cover_design:['cover_design'],interior_layout:['interior_layout'],author_proof:['author_proof'],quality:['final_files','print_readiness','publication_readiness'],
};
const scopeCategories:Record<ProductionScope,FileCategory[]> = {
  all:['design','proof','production'],files:['manuscript','cover_reference','supporting_document','design','proof','production'],
  editing:[],proofreading:[],cover_design:['design'],interior_layout:['design'],author_proof:['proof'],quality:['production'],
};
export default function ConnectedProjectWorkflow({api,project,onUpdate,scope='all'}:{api:PublishingOperationsAdapter;project:Project;onUpdate:(project:Project)=>void;scope?:ProductionScope}) {
  const [files,setFiles] = useState<PrivateFile[]>([]);
  const [fileCursor,setFileCursor] = useState<string|null>(null);
  const [milestone,setMilestone] = useState<WorkflowMilestoneId>(scopeMilestones[scope][0]??'editing');
  const [category,setCategory] = useState<'design'|'proof'|'production'>(scope==='author_proof'?'proof':scope==='quality'?'production':'design');
  const [file,setFile] = useState<File|null>(null);
  const [fileId,setFileId] = useState('');
  const [progress,setProgress] = useState<number|null>(null);
  const [busy,setBusy] = useState(false);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [fileSearch,setFileSearch]=useState('');
  const [preview,setPreview]=useState<{name:string;url:string;kind:'pdf'|'image'}|null>(null);
  const previewUrl=useRef<string|null>(null);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;if(previewUrl.current)URL.revokeObjectURL(previewUrl.current);previewUrl.current=null;};},[]);
  const attempt = useRef<{id:string;file?:PrivateFile}>({id:crypto.randomUUID()});
  useEffect(()=>{
    let current=true;
    if (!api.configured) return;
    setLoading(true);
    api.files(project.id).then(page=>{if(current){setFiles(page.items);setFileCursor(page.nextCursor);setLoading(false);}},
      failure=>{if(current){setError(failure.message);setLoading(false);}});
    return ()=>{current=false;};
  },[api,project.id]);
  if (!api.configured) return <Section title="Project workflow"><p>Workflow service unavailable.</p></Section>;
  async function run(work:()=>Promise<void>) {
    setBusy(true);setError('');
    try {await work();}
    catch (failure) {setError(failure instanceof Error?failure.message:'Unable to complete the action.');}
    finally {setBusy(false);setProgress(null);}
  }
  function replaceFile(record:PrivateFile) {setFiles(items=>[...items.filter(item=>item.id!==record.id),record]);}
  function upload(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=event.currentTarget;
    if (!file||project.state!=='active'||project.publishedDemo) return;
    void run(async()=>{
      const uploadAttempt=attempt.current;
      uploadAttempt.file ??= await api.reserve(project.id,file,category,uploadAttempt.id);
      setProgress(0);
      replaceFile(await api.upload(project.id,uploadAttempt.file,file,setProgress));
      attempt.current={id:crypto.randomUUID()};setFile(null);form.reset();
    });
  }
  function update(action:'assign'|'advance'|'schedule',payload:Record<string,unknown>) {
    if(project.state!=='active'||project.publishedDemo)return;
    void run(async()=>onUpdate(await api.updateProject(project.id,action,{expectedRevision:project.workflowRevision??1,...payload},crypto.randomUUID())));
  }
  const milestones=rows(project);
  const step=milestones.find(item=>item.id===milestone)??{id:milestone,state:'pending' as const,at:null,fileId:null,feedback:undefined};
  const permitted=dependencies[milestone]?.every(dep=>milestones.find(item=>item.id===dep)?.state==='approved')??true;
  const needsFile= ['cover_design','interior_layout'].includes(milestone)?'design':milestone==='author_proof'?'proof':milestone==='final_files'?'production':null;
  const staffFiles=files.filter(item=>scopeCategories[scope].includes(item.category));
  const visibleFiles=staffFiles.filter(item=>item.name.toLowerCase().includes(fileSearch.trim().toLowerCase()));
  const writable=project.state==='active'&&!project.publishedDemo;
  function closePreview(){if(previewUrl.current)URL.revokeObjectURL(previewUrl.current);previewUrl.current=null;setPreview(null);}
  function openPreview(item:PrivateFile){void run(async()=>{const blob=await api.readApprovedFile(project.id,item.id);const kind=blob.type==='application/pdf'?'pdf':['image/png','image/jpeg','image/webp'].includes(blob.type)?'image':null;if(!kind)throw new Error('This file type cannot be previewed safely. Use Download.');if(!mounted.current)return;closePreview();const url=URL.createObjectURL(blob);previewUrl.current=url;setPreview({name:item.name,url,kind});});}
  return <div className="quiet-production-workspace">
    {error&&<p role="alert" className="quiet-production-error">{error}</p>}
    {scope==='all'&&<ProjectMilestones project={project}/>}
    {scopeMilestones[scope].length>0&&<Section title={scope==='all'?"Assignments and milestones":"Milestone controls"}>
      <div className="space-y-4">
        {scope==='all'&&<form className="quiet-production-form" onSubmit={event=>{
          event.preventDefault();const data=new FormData(event.currentTarget);
          update('assign',{coordinatorUid:data.get('coordinator'),departmentAssignments:Object.fromEntries(
            ['editorial','design','production'].map(dept=>[dept,data.get(dept)]))});
        }}>
          <Input name="coordinator" aria-label="Coordinator ID" placeholder="Coordinator ID" defaultValue={project.coordinatorUid} required/>
          {['editorial','design','production'].map(dept=><Input key={dept} name={dept} aria-label={dept+' staff ID'} placeholder={dept+' staff ID'}
            defaultValue={project.departmentAssignments?.[dept]}/>)}
          <Button size="sm" type="submit" disabled={busy||!writable}>Save assignments</Button>
        </form>}
        <label className="block">Milestone <select value={milestone} onChange={event=>{setMilestone(event.target.value as WorkflowMilestoneId);setFileId('');}}>
          {Object.entries(stages).filter(([id])=>scopeMilestones[scope].includes(id as WorkflowMilestoneId)).map(([id,label])=><option key={id} value={id}>{label}</option>)}
        </select></label>
        <div className="quiet-project-list-row"><strong>{stages[milestone]}</strong><Status inline label={step.state.replaceAll('_',' ')} tone={step.state==='approved'?'success':'neutral'}/></div>
        {step.feedback&&<p className="whitespace-pre-wrap">Author feedback: {step.feedback}</p>}
        {!permitted && <p>Complete the preceding steps first.</p>}
        {needsFile && <label className="block">Approved file <select value={fileId} onChange={e=>setFileId(e.target.value)}>
          <option value="">Select file</option>{files.filter(item=>item.category===needsFile&&item.status==='approved').map(item=>
            <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
        <Button disabled={busy||!writable||!permitted||['approved','awaiting_author','not_required'].includes(step.state)||Boolean(needsFile&&!fileId)}
          onClick={()=>update('advance',{milestone,decision:milestone==='author_proof'?'awaiting_author':'approved',fileId:fileId||undefined})}>
          {milestone==='author_proof'?'Request author approval':'Approve milestone'}
        </Button>
        <form className="flex flex-wrap items-end gap-2" onSubmit={event=>{
          event.preventDefault();const data=new FormData(event.currentTarget);
          update('schedule',{milestone,due:new Date(String(data.get('due'))).toISOString(),priority:data.get('priority')});
        }}>
          <label>Due date <Input name="due" type="datetime-local" required/></label>
          <label>Priority <select name="priority"><option value="normal">Normal</option><option value="high">High</option></select></label>
          <Button type="submit" variant="secondary" disabled={busy||!writable||!permitted||['approved','not_required'].includes(step.state)}>Schedule</Button>
        </form>
      </div>
    </Section>}
    {(scopeCategories[scope].length>0)&&<Section title={scope==='files'?"Private files & versions":"Working files"}>
      <div className="space-y-3">
        {writable&&<form className="flex flex-wrap items-end gap-2" onSubmit={upload}>
          <label>Category <select value={category} onChange={event=>{setCategory(event.target.value as typeof category);attempt.current={id:crypto.randomUUID()};}}>
            {([["design","Design"],["proof","Author proof"],["production","Final production PDF"]] as const).filter(([value])=>scopeCategories[scope].includes(value)).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Private file <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" required
            onChange={event=>{setFile(event.target.files?.[0]??null);attempt.current={id:crypto.randomUUID()};}}/></label>
          <Button type="submit" disabled={busy}>Upload</Button>
        </form>}
        <Input aria-label="Search private files" placeholder="Search private files..." value={fileSearch} onChange={e=>setFileSearch(e.target.value)}/>
        {progress!==null && <p role="status">Upload {progress}%</p>}
        {loading ? <AstralinkLoader label="Loading private files…" /> : staffFiles.length===0 && <p>No production files yet.</p>}
        {!loading&&staffFiles.length>0&&visibleFiles.length===0&&<p>No matching files.</p>}
        {visibleFiles.map(item=><div key={item.id} className="quiet-project-list-row">
          <div className="min-w-0"><strong>{item.name}</strong><p>v{item.version} · {item.category.replaceAll('_',' ')}</p></div><Status inline label={item.status.replaceAll('_',' ')}/>
          {writable && item.status==='quarantined' && <Button size="sm" disabled={busy} onClick={()=>void run(async()=>{
            replaceFile(await api.clearFile(project.id,item,crypto.randomUUID()));
          })}>Clear quarantine</Button>}
          {item.status==='approved' && <div className="flex flex-wrap gap-2">{/\.(pdf|png|jpe?g|webp)$/i.test(item.name)&&<Button size="sm" variant="secondary" disabled={busy} onClick={()=>openPreview(item)}>Preview</Button>}<Button size="sm" variant="secondary" disabled={busy}
            onClick={()=>void run(()=>api.download(project.id,item.id,item.name))}>Download</Button></div>}
        </div>)}
        {fileCursor && <Button variant="secondary" disabled={busy} onClick={()=>void run(async()=>{
          const page=await api.files(project.id,fileCursor);setFiles(old=>[...old,...page.items]);setFileCursor(page.nextCursor);
        })}>Load more files</Button>}
      </div>
    </Section>}
    {preview&&<Section title={preview.name} action={<Button variant="secondary" size="sm" onClick={closePreview}>Close preview</Button>}><p className="quiet-project-muted">Download if preview is unavailable.</p>{preview.kind==='image'?<img className="quiet-production-image" src={preview.url} alt={preview.name}/>:<iframe className="quiet-production-pdf" sandbox="" title={preview.name} src={preview.url}/>}</Section>}
  </div>;
}

export function ProjectWorkflowHistory({api,projectId}:{api:PublishingOperationsAdapter;projectId:string}) {
  const [rows,setRows] = useState<{id:string;type:string;at:string}[]>([]);
  const [cursor,setCursor] = useState<string|null>(null);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  useEffect(()=>{
    let current=true;
    if(!api.configured) return;
    api.history(projectId,null).then(page=>{
      if(current){setRows(page.items);setCursor(page.nextCursor);setLoading(false);}
    },failure=>{if(current){setError(failure.message);setLoading(false);}});
    return ()=>{current=false;};
  },[api,projectId]);
  return <Section title="Project activity">
    {!api.configured ? <p>Activity service unavailable.</p> : error ? <p role="alert">{error}</p> :
      loading ? <AstralinkLoader label="Loading project activity…" /> :
        rows.length===0 ? <p>No recorded activity yet.</p> : <ol className="space-y-2">
          {rows.map(row=><li key={row.id}>{row.type.replaceAll(/[_.]/g,' ')} · {new Date(row.at).toLocaleString()}</li>)}
        </ol>}
    {cursor && <Button variant="secondary" onClick={()=>{
      setLoading(true);
      void api.history(projectId,cursor).then(page=>{
        setRows(previous=>[...previous,...page.items]);setCursor(page.nextCursor);setLoading(false);
      },failure=>{setError(failure.message);setLoading(false);});
    }} disabled={loading}>Load more</Button>}
  </Section>;
}
