import {afterEach, expect, it, vi} from 'vitest';
import {reserveAndUploadProjectFile, submitProjectSubmission} from '../../src/features/account/authorProjectWorkspaceClient';

const input = {apiOrigin:'https://test.invalid', token:'fixture', projectId:'demo',
  file:new File(['test'], 'sample.txt', {type:'text/plain'}), category:'manuscript' as const};
afterEach(() => { vi.unstubAllGlobals(); });

it.each([false,true])('supports direct and legacy responses (wrapped=%s)', async wrapped => {
  const file = {id:'file-1',status:'quarantined'};
  const submission = {id:'sub-1',fileId:file.id};
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json(wrapped ? {file} : file))
    .mockResolvedValueOnce(Response.json(wrapped ? {file} : file))
    .mockResolvedValueOnce(Response.json(wrapped ? {submission} : submission));
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('XMLHttpRequest', undefined);
  expect(await reserveAndUploadProjectFile(input)).toEqual(file);
  expect(request.mock.calls[1][0]).toMatch(/files\/file-1\/content$/);
  expect(await submitProjectSubmission({...input,kind:'manuscript',payload:{fileId:file.id}})).toEqual(submission);
});

it.each(['file-1','wrong'])('checks browser upload response identity %s', async id => {
  vi.stubGlobal('fetch', async () => Response.json({id:'file-1'}));
  vi.stubGlobal('XMLHttpRequest', class {
    upload = {};
    status = 200;
    responseText = JSON.stringify({id});
    onload?: () => void;
    open() {}
    setRequestHeader() {}
    send() { this.onload?.(); }
  });
  const result = reserveAndUploadProjectFile(input);
  if (id === 'wrong') await expect(result).rejects.toThrow();
  else await expect(result).resolves.toEqual({id});
});

it('rejects invalid reservations before uploading bytes', async () => {
  const request = vi.fn().mockResolvedValue(Response.json({id:'../other'}));
  vi.stubGlobal('fetch', request);
  await expect(reserveAndUploadProjectFile(input)).rejects.toThrow(/initialize/);
  expect(request).toHaveBeenCalledTimes(1);
});
