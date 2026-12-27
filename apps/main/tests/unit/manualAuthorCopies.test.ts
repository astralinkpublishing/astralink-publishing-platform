import {afterEach, expect, it, vi} from 'vitest';
import {WORKSPACE_TAB_ORDER, loadWorkspaceDetailGroups} from '../../src/features/account/authorProjectWorkspaceClient';
import {BOOK_WORKSPACE_SECTIONS} from '../../src/lib/bookWorkspaceSections';

afterEach(()=>vi.unstubAllGlobals());
it('omits copy ordering and reads only the signed terms for commercial details',async()=>{
  expect(WORKSPACE_TAB_ORDER).not.toContain('copies');
  expect(BOOK_WORKSPACE_SECTIONS.map(section=>section.id)).not.toContain('copies');
  const request = vi.fn().mockResolvedValue(Response.json({terms:{includedAuthorCopies:5}}));
  vi.stubGlobal('fetch',request);
  const result = await loadWorkspaceDetailGroups({apiOrigin:'https://publisher.test',token:'fixture',projectId:'book-one',groups:['commercial']});
  expect(result.signedTerms?.includedAuthorCopies).toBe(5);
  expect(request.mock.calls.map(([url])=>url)).toEqual(['https://publisher.test/api/v1/publishing-projects/book-one/commercial/signed-terms']);
});
