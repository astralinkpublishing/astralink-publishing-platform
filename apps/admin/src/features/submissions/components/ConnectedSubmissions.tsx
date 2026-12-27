import { AstralinkLoader } from '../../../../../main/src/components/common/AstralinkLoader';
import {useEffect, useRef, useState} from 'react';
import type {FormEvent} from 'react';
import {Button, Input, Section, Status} from '@/design-system';
import type {ConnectedSubmission, PrivateFile, PublishingOperationsAdapter, SubmissionKind} from '../../../backend/publishingOperations';

const labels:Record<SubmissionKind,string> = {
  manuscript:'Manuscript',cover_brief:'Cover brief',profile_update:'Author biography',author_correction:'Author corrections',
};
const coverFields = {
  preferredStyle:'Preferred style',preferredColors:'Preferred colours',typographyPreferences:'Typography',
  coverTitleRequirement:'Cover title',coverSubtitleRequirement:'Cover subtitle',
  frontCoverInstructions:'Front cover instructions',backCoverInstructions:'Back cover instructions',
  additionalInstructions:'Additional instructions',
};
const statusLabel = (value:string) => value.replaceAll('_',' ');
const summarize = (item:ConnectedSubmission) =>
  item.fileName || item.conceptDescription || item.proposedBio || item.correctionText || labels[item.kind];

export default function ConnectedSubmissions({api,projectId,kind,author,onReviewed}:{
  api:PublishingOperationsAdapter;projectId:string;kind:SubmissionKind;author:boolean;onReviewed?:()=>void;
}) {
  const [items,setItems] = useState<ConnectedSubmission[]>([]);
  const [latest,setLatest] = useState<ConnectedSubmission|null>(null);
  const [approvedVersionId,setApprovedVersionId] = useState<string|null>(null);
  const [cursor,setCursor] = useState<string|null>(null);
  const [files,setFiles] = useState<PrivateFile[]>([]);
  const [fileCursor,setFileCursor] = useState<string|null>(null);
  const [load,setLoad] = useState(0);
  const [loading,setLoading] = useState(true);
  const [loadFailed,setLoadFailed] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [feedback,setFeedback] = useState('');
  const [notes,setNotes] = useState('');
  const [assignee,setAssignee] = useState('');
  const [externalVerified,setExternalVerified] = useState(false);
  const [mode,setMode] = useState<'file'|'link'>('file');
  const [selectedFile,setSelectedFile] = useState<File|null>(null);
  const [support,setSupport] = useState<File[]>([]);
  const [progress,setProgress] = useState<number|null>(null);
  const attempt = useRef({key:crypto.randomUUID(),uploads:new Map<File,PrivateFile>()});

  useEffect(()=>{
    let current = true;
    if (!api.configured) return;
    setLoading(true);setLoadFailed(false);setError('');
    // Reload unmounts the native file inputs. Discard their associated files too.
    setSelectedFile(null);setSupport([]);
    Promise.all([api.submissions(projectId,kind),kind==='manuscript'?api.manuscriptFiles(projectId):api.files(projectId)]).then(([rows,attachments])=>{
      if (!current) return;
      setItems(rows.items);setLatest(rows.latest);setApprovedVersionId(rows.approvedVersionId);setCursor(rows.nextCursor);
      setFiles(attachments.items);setFileCursor(attachments.nextCursor);
      setLoading(false);
    }, failure=>{
      if (!current) return;
      setLoadFailed(true);
      setError(failure instanceof Error && failure.message ? failure.message : 'Unable to load submissions.');
      setLoading(false);
    });
    return ()=>{current=false;};
  },[api,projectId,kind,load]);

  if (!api.configured) return <Section title={labels[kind]}><p>Submission service unavailable.</p></Section>;

  async function run(work:()=>Promise<void>) {
    setBusy(true);setError('');
    try { await work(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to complete this action.'); }
    finally { setBusy(false);setProgress(null); }
  }

  async function upload(file: File, category:Parameters<PublishingOperationsAdapter['reserve']>[2]) {
    const cache=attempt.current.uploads;
    let reserved=cache.get(file);
    if (!reserved) {
      reserved=await api.reserve(projectId,file,category,attempt.current.key+'-file-'+(file===selectedFile?'main':support.indexOf(file)),
        category==='manuscript' ? latest?.fileId ?? undefined : undefined);
      cache.set(file,reserved);
    }
    if (reserved.status==='awaiting_upload') {
      setProgress(0);
      reserved=await api.upload(projectId,reserved,file,setProgress);
      cache.set(file,reserved);
    }
    return reserved.id;
  }

  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form=event.currentTarget;
    const values=new FormData(form);
    void run(async()=>{
      if (support.length > 8) throw new Error('Choose up to 8 supporting files.');
      const uploads = selectedFile && (kind !== 'manuscript' || mode === 'file') ? [selectedFile, ...support] : support;
      if (uploads.some(file => !file.size || file.size > 20_000_000)) {
        throw new Error('Choose a non-empty file up to 20 MB.');
      }
      const payload:Record<string,unknown>={submissionNotes:values.get('submissionNotes') ?? '',
        previousVersionId:latest?.id,expectedRevision:latest?.revision};
      if (kind==='manuscript') {
        if (mode==='file') {
          if (!selectedFile) throw new Error('Select a manuscript file.');
          payload.fileId=await upload(selectedFile,'manuscript');
        } else {
          payload.externalUrl=values.get('externalUrl');payload.fileName=values.get('fileName');
        }
      } else if (kind==='profile_update') {
        payload.proposedBio=values.get('content');
        payload.photoAction=selectedFile ? 'upload_replacement' : 'keep_existing';
        if (selectedFile) payload.photoFileId=await upload(selectedFile,'profile_photo');
      } else {
        payload[kind==='cover_brief'?'conceptDescription':'correctionText']=values.get('content');
        if (kind==='cover_brief') {
          for (const field of Object.keys(coverFields)) payload[field]=values.get(field);
        }
      }
      const ids=[];
      for (const file of support) ids.push(await upload(file,kind==='cover_brief'?'cover_reference':'supporting_document'));
      payload.supportingFileIds=ids;
      payload.externalLinks=String(values.get('supportingLink')??'').trim().split(/\n+/).filter(Boolean);
      await api.submit(projectId,kind,payload,attempt.current.key);
      attempt.current={key:crypto.randomUUID(),uploads:new Map()};
      form.reset();setSelectedFile(null);setSupport([]);setLoad(n=>n+1);onReviewed?.();
    });
  }

  function review(item:ConnectedSubmission,status:string) {
    void run(async()=>{
      await api.review(projectId,item,{status,authorFeedback:feedback,internalNotes:notes,
        reviewerUid:assignee.trim()||undefined,externalLinkVerified:externalVerified},crypto.randomUUID());
      setFeedback('');setNotes('');setAssignee('');setExternalVerified(false);
      setLoad(n=>n+1);onReviewed?.();
    });
  }

  if (loadFailed) return <Section title={labels[kind]}>
    <p role="alert" className="mb-3 text-sm text-[var(--ds-danger-text)]">{error}</p>
    <Button variant="secondary" onClick={()=>setLoad(n=>n+1)}>Retry loading submissions</Button>
  </Section>;

  const canSubmit = !latest || ['corrections_requested','approved','rejected'].includes(latest.workflowStatus);
  const isUnderReview = latest?.workflowStatus === 'under_review';
  const canReview = latest && ['pending_review','resubmitted','under_review'].includes(latest.workflowStatus);
  const visibleItems = [...new Map([...(latest?[latest]:[]),...items].map(item=>[item.id,item])).values()].sort((a,b)=>b.versionNumber-a.versionNumber);
  const resetAttempt = () => {attempt.current={key:crypto.randomUUID(),uploads:new Map()};};
  return <Section title={labels[kind]} action={<Button variant="secondary" size="sm" className="min-h-11" onClick={()=>setLoad(n=>n+1)} disabled={loading||busy}>Refresh</Button>}>
    <div className="space-y-4">
      {error && <p role="alert">{error}</p>}
      {loading ? <AstralinkLoader label="Loading submissions…" /> : visibleItems.length===0 ? (author && canSubmit ? null : <p>No submissions yet.</p>) :
        <ul className="space-y-2">{visibleItems.map(item=><li key={item.id} className="border-b pb-2">
          <div className="flex flex-wrap items-center gap-2"><strong>Version {item.versionNumber}</strong>
            <Status label={item.id===approvedVersionId?'Selected approved version':statusLabel(item.workflowStatus)} tone={item.workflowStatus==='approved'?'success':'neutral'}/>
          </div>
          <p className="whitespace-pre-wrap break-words">{summarize(item)}</p>
          {item.kind==='manuscript' && item.workflowStatus==='approved' && item.fileId &&
            <Button size="sm" variant="secondary" disabled={busy} onClick={()=>void run(()=>api.download(projectId,item.fileId!,item.fileName||'Manuscript'))}>
              Download approved manuscript
            </Button>}
          {item.authorFeedback && <p className="whitespace-pre-wrap break-words">Feedback · {item.authorFeedback}</p>}
          {!author && item.reviewerUid && <p>Reviewer · {item.reviewerUid}</p>}
          {!author && item.internalNotes && <p className="whitespace-pre-wrap">Internal note · {item.internalNotes}</p>}
          {[...(item.externalUrl?[item.externalUrl]:[]),...(item.externalLinks??[])].map((url,index)=>
            <a key={index} className="block underline" href={url} rel="noopener noreferrer" target="_blank">Open sharing link</a>)}
        </li>)}</ul>}
      {cursor && <Button variant="secondary" disabled={busy} onClick={()=>void run(async()=>{
        const page=await api.submissions(projectId,kind,cursor);setItems(old=>[...old,...page.items]);setCursor(page.nextCursor);
      })}>Load earlier versions</Button>}
      {!loading && canSubmit && <form className="space-y-3" onSubmit={submit} onChange={resetAttempt}>
        {kind==='manuscript' ? <>
          {author ? <div role="group" aria-label="Manuscript source" className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--ds-surface-subtle)] p-1 border border-[var(--ds-border)]">
            {(['file','link'] as const).map(source=>
              <button key={source} type="button" aria-pressed={mode===source} disabled={busy}
                className="min-h-11 rounded-lg text-sm font-medium text-[var(--ds-slate)] aria-pressed:bg-[var(--ds-navy)] aria-pressed:text-white"
                onClick={()=>{
                  if (source===mode) return;
                  resetAttempt();setSelectedFile(null);setMode(source);setError('');
                }}>{source==='file'?'Upload file':'Share link'}</button>)}
          </div> : <label className="block">Source <select value={mode} disabled={busy} onChange={event=>{setMode(event.target.value as typeof mode);setSelectedFile(null);}}>
            <option value="file">Private upload</option><option value="link">External HTTPS link</option>
          </select></label>}
          {mode==='file' ? <label className={author ? 'block rounded-xl border border-dashed border-[var(--ds-border)] bg-white p-4 text-sm' : 'block'}>
            <span className="block font-semibold">{author?'Private upload':'Manuscript'}</span>
            <span className="mt-1 block text-sm text-[var(--ds-slate)]">DOCX, PDF or TXT · Up to 20 MB</span>
            <input type="file" accept=".docx,.pdf,.txt" required disabled={busy}
              className="mt-3 block w-full min-w-0 text-sm file:mr-3 file:cursor-pointer file:rounded-lg file:bg-[var(--ds-navy)] file:px-4 file:py-3 file:text-white"
              onChange={event=>setSelectedFile(event.target.files?.[0]??null)}/>
          </label> : <>
            <Input label={author?"File name":undefined} disabled={busy} aria-label="Manuscript filename" name="fileName" placeholder="Manuscript filename" required/>
            <Input label={author?"Sharing link (HTTPS)":undefined} disabled={busy} aria-label="External HTTPS link" name="externalUrl" placeholder="https://" type="url" required/>
            {author && <p className="text-sm text-[var(--ds-slate)]">Give the publishing team access to the file before submitting.</p>}
          </>}
        </> : <textarea className="block w-full rounded border p-2" aria-label={labels[kind]} name="content" placeholder={labels[kind]} required/>}
        {kind==='cover_brief' && <details><summary>Cover details</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">{Object.entries(coverFields).map(([name,label])=>
            <Input key={name} label={label} name={name}/>)}</div>
        </details>}
        {kind==='profile_update' && <label className="block">Profile photo (optional) <input type="file" accept=".jpg,.jpeg,.png,.webp"
          onChange={event=>setSelectedFile(event.target.files?.[0]??null)}/></label>}
        <details open={!author} className="space-y-3">
        <summary className="cursor-pointer min-h-11 py-2 text-sm font-medium">Supporting files and links (optional)</summary>
        <label className="block">Supporting files (up to 8, 20 MB each) <input className="block w-full min-w-0" type="file" multiple
          onChange={event=>setSupport(Array.from(event.target.files??[]))}/></label>
        <textarea className="block w-full rounded border p-2" aria-label="Supporting HTTPS links" name="supportingLink" placeholder="Supporting HTTPS links, one per line"/>
        </details>
        <textarea className="block w-full rounded border p-2" aria-label="Submission notes" name="submissionNotes" placeholder="Submission notes"/>
        {progress!==null && <div role="status" className="space-y-1 text-sm"><progress className="block w-full" aria-label="File upload" max={100} value={progress}/>{progress===100 ? 'Checking file…' : `Uploading ${progress}%`}</div>}
        <Button type="submit" variant={author?"primary":"secondary"} className="min-h-11" disabled={busy}>{busy?'Saving…':latest?'Submit new version':'Submit for review'}</Button>
      </form>}
      {!author && canReview && <div className="space-y-3">
        <Input aria-label="Reviewer UID" value={assignee} onChange={e=>setAssignee(e.target.value)} placeholder="Assign reviewer by UID"/>
        <textarea className="block w-full rounded border p-2" aria-label="Author-visible feedback" value={feedback} onChange={e=>setFeedback(e.target.value)} placeholder="Author-visible feedback"/>
        <textarea className="block w-full rounded border p-2" aria-label="Private internal note" value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Private internal note"/>
        {isUnderReview && (latest.externalUrl || latest.externalLinks?.length>0) && <label className="block">
          <input type="checkbox" checked={externalVerified} onChange={e=>setExternalVerified(e.target.checked)}/> I verified the external files
        </label>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy||!assignee.trim()} variant="secondary" onClick={()=>review(latest,'assign_reviewer')}>Assign reviewer</Button>
          {!isUnderReview && <Button disabled={busy} onClick={()=>review(latest,'under_review')}>Start review</Button>}
          {isUnderReview && <><Button disabled={busy} onClick={()=>review(latest,'approved')}>Approve version</Button>
            <Button disabled={busy||!feedback.trim()} variant="secondary" onClick={()=>review(latest,'corrections_requested')}>Request corrections</Button></>}
          <Button disabled={busy||!feedback.trim()} variant="secondary" onClick={()=>review(latest,'rejected')}>Reject</Button>
        </div>
      </div>}
      {files.some(file=>!['production','proof','design'].includes(file.category)) && <div className="space-y-2">
        <h3 className="font-semibold">Private files</h3>
        {files.filter(file=>!['production','proof','design'].includes(file.category)).map(file=>
          <div key={file.id} className="flex flex-wrap items-center gap-2">
            <span>{file.name} · v{file.version}</span><Status label={statusLabel(file.status)}/>
            {!author && file.status==='quarantined' && <>
              <Button size="sm" disabled={busy} onClick={()=>void run(async()=>{
                await api.clearFile(projectId,file,crypto.randomUUID());setLoad(n=>n+1);
              })}>Clear quarantine</Button>
              <Button size="sm" variant="secondary" disabled={busy||!feedback.trim()} onClick={()=>void run(async()=>{
                await api.rejectFile(projectId,file,feedback,crypto.randomUUID());setLoad(n=>n+1);
              })}>Reject file</Button>
            </>}
            {file.status==='approved' && <Button size="sm" variant="secondary" disabled={busy}
              onClick={()=>void run(()=>api.download(projectId,file.id,file.name))}>Download</Button>}
          </div>)}
      </div>}
      {fileCursor && <Button variant="secondary" disabled={busy} onClick={()=>void run(async()=>{
        const page=await (kind==='manuscript'?api.manuscriptFiles(projectId,fileCursor):api.files(projectId,fileCursor));setFiles(old=>[...old,...page.items]);setFileCursor(page.nextCursor);
      })}>Load more files</Button>}
    </div>
  </Section>;
}

export function ConnectedSubmissionWorkspace({api,projectId,kinds,author,onReviewed}:{
  api:PublishingOperationsAdapter;projectId:string;kinds:readonly SubmissionKind[];author:boolean;onReviewed?:()=>void;
}) {
  const [selected,setSelected] = useState(kinds[0]);
  return <div className="space-y-3">
    <label className={author?"flex flex-wrap items-center gap-2 text-sm font-medium":"block"}>Submission type
      <select className={author?"min-h-11 min-w-0 max-w-full flex-1 rounded-lg border border-[var(--ds-border)] bg-white px-2 text-[var(--ds-navy)] sm:flex-none":undefined} value={selected}
      onChange={event=>setSelected(event.target.value as SubmissionKind)}>
      {kinds.map(kind=><option key={kind} value={kind}>{labels[kind]}</option>)}
    </select></label>
    <ConnectedSubmissions key={projectId+':'+selected} api={api} projectId={projectId}
      kind={selected} author={author} onReviewed={onReviewed}/>
  </div>;
}
