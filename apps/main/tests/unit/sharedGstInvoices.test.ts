import {loadAccountDocuments} from '../../src/features/account/accountDocumentsClient';
import {afterEach, expect, it, vi} from 'vitest';
import {loadWorkspaceDetailGroups} from '../../src/features/account/authorProjectWorkspaceClient';

const options = {apiOrigin:'https://publisher.test',token:'fixture',projectId:'book-one',
  groups:['documents'] as const,includeGstInvoices:true};
const file = {id:'invoice-one',name:'Invoice.pdf',status:'approved',category:'publishing_invoice'};
afterEach(()=>vi.unstubAllGlobals());

it('lists shared PDF invoices separately from receipts without a provider invoice ID', async()=>{
  const request = vi.fn().mockResolvedValueOnce(Response.json({items:[
    file,{...file,status:'quarantined'},{...file,category:'manuscript'},{...file,name:'wrong.txt'},
  ],nextCursor:'page2'})).mockResolvedValueOnce(Response.json({items:[{...file,id:'invoice-two'}]}));
  vi.stubGlobal('fetch',request);
  const result = await loadWorkspaceDetailGroups(options);
  expect(result.gstInvoices?.map(row=>row.id)).toEqual(['invoice-one','invoice-two']);
  expect(result.paymentAcknowledgments).toEqual([]);
  expect(request.mock.calls.map(([url])=>url)).toEqual(['','&cursor=page2'].map(suffix=>
    options.apiOrigin+'/api/v1/publishing-projects/book-one/files?category=publishing_invoice'+suffix));
  expect(request.mock.calls[0][1]).toMatchObject({cache:'no-store',redirect:'error',headers:{Authorization:'Bearer fixture'}});
});

it('keeps denied invoices private and distinguishes failure from an empty list',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(null,{status:403})));
  expect(await loadWorkspaceDetailGroups(options)).toMatchObject({gstInvoices:[],invoiceError:true});
});

it('skips invoice requests for excluded records and invalid project IDs',async()=>{
  const request = vi.fn();
  vi.stubGlobal('fetch',request);
  await loadWorkspaceDetailGroups({...options,includeGstInvoices:false});
  await loadWorkspaceDetailGroups({...options,projectId:'../other'});
  expect(request).not.toHaveBeenCalled();
});

it('renders the shared document once and hides commercial invoices on internal tests',async()=>{
  const {createElement} = await import('react');
  const {renderToStaticMarkup} = await import('react-dom/server');
  const {DocumentsPanel} = await import('../../src/components/account/AuthorWorkspaceProductionModules');
  const invoices = [{...file,status:'approved' as const,size:60,version:1,revision:2}];
  const render = (isInternalTestRecord:boolean) => renderToStaticMarkup(createElement(DocumentsPanel,{
    agreement:null,agreementPdfRevision:null,invoices,files:invoices,production:null,
    isInternalTestRecord,paymentAcknowledgments:[],busyDownloadId:null,
    onDownloadAgreementPdf:vi.fn(),onDownloadFile:vi.fn(),onRetryInvoices:vi.fn(),
  }));
  expect(render(false).split('Invoice.pdf')).toHaveLength(2);
  expect(render(false)).toContain('Download PDF');
  expect(render(true)).not.toContain('Invoice.pdf');
});

function libraryFixture(denied=false){
  const request=vi.fn(async(url:string)=>{
    if(url.endsWith('/workspace'))return Response.json({authorId:'author-one',agreements:[],royalties:[],projects:[
      {id:'book-one',title:'First Book',authorId:'author-one'},
      {id:'internal',isInternalTestRecord:true},{id:'demo',plan:{source:'razorpay_test'}},
      {id:'excluded',excludeFromCommercialReporting:true},
    ]});
    if(url.endsWith('/production'))return Response.json({});
    if(url.endsWith('/book-one/files?category=publishing_invoice')){
      return denied?new Response(null,{status:403}):Response.json({items:[file,file,{...file,id:'draft',status:'quarantined'}]});
    }
    throw Error('Unexpected request');
  });
  vi.stubGlobal('fetch',request);
  return request;
}

it('indexes shared invoices once per project and skips test billing in My Documents',async()=>{
  const request=libraryFixture();
  const result=await loadAccountDocuments(options.apiOrigin,options.token,[],true,new AbortController().signal);
  expect(result.issues).toEqual([]);
  expect(result.rows).toEqual([expect.objectContaining({kind:'invoice',projectId:'book-one',fileId:file.id,fileName:file.name,detail:'First Book · Invoice.pdf'})]);
  expect(request.mock.calls.filter(([url])=>url.includes('/files?'))).toHaveLength(1);
});

it('reports a denied invoice list independently from an empty library',async()=>{
  libraryFixture(true);
  expect(await loadAccountDocuments(options.apiOrigin,options.token,[],true,new AbortController().signal)).toEqual({rows:[],issues:['invoice']});
});

it('deduplicates approved PDFs when consecutive pages overlap',async()=>{
  vi.stubGlobal('fetch',vi.fn()
    .mockResolvedValueOnce(Response.json({items:[file],nextCursor:'next'}))
    .mockResolvedValueOnce(Response.json({items:[file]})));
  const result=await loadWorkspaceDetailGroups(options);
  expect(result.gstInvoices).toEqual([file]);
});
