import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoCrm} from '../src/features/authors/crmModel.ts';
import {createDemoProjects} from '../src/features/projects/projectModel.ts';
import {
  createDefaultDraftParts, createInitialBookCoverState, createInitialIsbnRecords, createInitialPublishingProgress,
} from '../src/features/projects/bookProductionModel.ts';
import {buildAuthorBookDirectory, deriveAdaptiveHomeModel} from '../src/features/portal/authorAccountModel.ts';

for (const review of ['cover','draft','proof'] as const) {
  test('home and book card identify the pending '+review+' review',()=>{
    const project = createDemoProjects()[0];
    if (review === 'proof') project.versions[1].kind = 'ebook_asset';
    const author = createDemoCrm().authors.find(a=>a.id===project.authorId)!;
    const atNow = '2026-12-23T12:00:00Z';
    const ops = {catalogue:[],runs:[],included:[],shipments:[]};
    const cover = createInitialBookCoverState(project);
    const draftParts = createDefaultDraftParts(project);
    if (review === 'cover') cover.approvalStatus = 'awaiting_selection';
    if (review === 'draft') draftParts[0].status = 'awaiting_approval';
    const production = {projectId:project.id,cover,draftParts,revision:1,updatedAt:null,
      isbnByEdition:createInitialIsbnRecords(project),publishing:createInitialPublishingProgress(project,ops)};
    const directory = buildAuthorBookDirectory({author,books:[project],agreements:[],ops,demo:true,atNow,
      productionByProjectId:{[project.id]:production}});
    const {primaryAction} = deriveAdaptiveHomeModel({
      directory,atNow,eligibility:{state:'activated_author'},financeRecords:[],profileCompletion:{},
      scoped:{allAuthorAgreements:[],earnings:{allStatements:[]}},
    } as Parameters<typeof deriveAdaptiveHomeModel>[0]);
    assert.equal(directory[0].pendingActionCta,'Review '+review);
    assert.equal(primaryAction.ctaLabel,directory[0].pendingActionCta);
    assert.equal(primaryAction.targetBookSection,'proofs');
    assert.equal(primaryAction.targetProjectId,project.id);
  });
}
