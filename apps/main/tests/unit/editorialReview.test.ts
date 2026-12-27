import {afterEach, expect, it, vi} from 'vitest';
import {loadWorkspaceDetailGroups,canSubmitNewManuscript} from '../../src/features/account/authorProjectWorkspaceClient';

const input={apiOrigin:'https://publisher.test',token:'fixture',projectId:'book'};
afterEach(()=>vi.unstubAllGlobals());

it('uses the server head for revisions even if the first page is stale',async()=>{
  const latest={id:'v2',versionNumber:2,revision:5,workflowStatus:'corrections_requested'};
  vi.stubGlobal('fetch',async()=>Response.json({items:[{id:'v1'},{...latest,revision:1}],latest}));
  const result=await loadWorkspaceDetailGroups({...input,groups:['submissions']});
  expect(result.manuscripts).toEqual([latest,{id:'v1'}]);
  expect(result.corrections?.[0]).toEqual(latest);
  expect(canSubmitNewManuscript(result.manuscripts?.[0]).allowed).toBe(true);
});

it('does not treat denied reads as empty manuscript or production history',async()=>{
  vi.stubGlobal('fetch',async()=>new Response(null,{status:403}));
  const result=await loadWorkspaceDetailGroups({...input,groups:['production','submissions']});
  expect(result).toMatchObject({production:null,productionError:true,submissionsError:true});
});

it('displays page ranges, current edits and previous draft feedback from production',async()=>{
  vi.stubGlobal('fetch',async()=>Response.json({draftParts:[{
    label:'Part 1',pageRange:'Pages 1–30',feedback:'Page 7',history:[{feedback:'Page 4'}],
  }]}));
  const result=await loadWorkspaceDetailGroups({...input,groups:['production']});
  expect(result.production?.draftParts[0]).toMatchObject({
    title:'Part 1 · Pages 1–30',authorFeedback:'Page 7',history:[{note:'Page 4'}],
  });
});

import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {RoyaltiesPanel} from '../../src/components/account/AuthorWorkspaceProductionModules';
import {respondToCoverConcepts} from '../../src/features/account/authorProjectWorkspaceClient';

it('sends the version and file of the selected cover option',async()=>{
  const request=vi.fn().mockResolvedValue(Response.json({}));
  vi.stubGlobal('fetch',request);
  const choice={responseAction:'approve',selectedSlot:'option_2',version:3,fileId:'art'} as const;
  await respondToCoverConcepts({...input,...choice});
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({action:'author_response',...choice});
});

it('withholds duplicate or invalid totals and displays only paid transfer references',()=>{
  const row={id:'one',projectId:'book',status:'Processing',units:1,period:'Q1',channel:'Direct',
    amount:12000,utrReference:'ref-hidden',publishedToAuthor:true};
  const render=(rows:typeof row[])=>renderToStaticMarkup(createElement(RoyaltiesPanel,{
    royalties:rows,isInternalTestRecord:false,
  }));
  expect(render([row,row])).toContain('could not be verified');
  expect(render([{...row,status:'Unpaid'}])).toContain('could not be verified');
  const html=render([row,{...row,id:'two',status:'Paid',utrReference:'ref-paid'}]);
  expect(html).toContain('ref-paid');
  expect(html).not.toContain('ref-hidden');
  expect(html).toContain('240');
});
