import { describe, expect, it } from 'vitest';
import { BOOK_WORKSPACE_SECTIONS, sectionForModule, sectionModules, defaultModuleForSection, chooseSectionModule, bookRecordsHref, readBookRecordsTarget } from '../../src/lib/bookWorkspaceSections';
import { WORKSPACE_TAB_ORDER, type WorkspaceModuleAccess } from '../../src/features/account/authorProjectWorkspaceClient';

describe('UA07-R shared book sections',()=>{
 it('maps every existing module exactly once into the approved five sections',()=>{
  const ids=BOOK_WORKSPACE_SECTIONS.flatMap(section=>[...section.modules]);
  expect(BOOK_WORKSPACE_SECTIONS.map(s=>s.label)).toEqual(['Progress','Proofs','Agreement','Files','Listings']);
  expect(ids.slice().sort()).toEqual([...WORKSPACE_TAB_ORDER].sort());
  expect(new Set(ids).size).toBe(ids.length);
  expect(sectionForModule('royalties')).toBe('progress');
  expect(sectionForModule('documents')).toBe('agreement');
 });
 it('keeps locked modules visible and selects an enabled pending module first',()=>{
  const modules: WorkspaceModuleAccess[]=[
   {id:'production',label:'Production',shortLabel:'Production',availability:'enabled',pendingCount:1},
   {id:'cover',label:'Cover',shortLabel:'Cover',availability:'locked',pendingCount:4},
   {id:'editing',label:'Editing',shortLabel:'Editing',availability:'enabled',pendingCount:0},
  ];
  expect(sectionModules('proofs',modules).map(m=>m.id)).toEqual(['cover','editing','production']);
  expect(chooseSectionModule('proofs',modules)).toBe('production');
  expect(chooseSectionModule('proofs',[])).toBe(defaultModuleForSection('proofs'));
 });
 it('validates deep links without granting access',()=>{
  const href=bookRecordsHref('book_123','files');
  expect(readBookRecordsTarget(href.slice(href.indexOf('?')))).toEqual({projectId:'book_123',section:'files'});
  expect(readBookRecordsTarget('?accountTab=publishing&project=book_123&recordSection=unknown')).toEqual({projectId:'book_123',section:'progress'});
  expect(readBookRecordsTarget('?accountTab=publishing&project=../admin')).toBeNull();
  expect(readBookRecordsTarget('?accountTab=orders&project=book_123')).toBeNull();
  expect(bookRecordsHref('../admin','files')).toBe('/account?accountTab=publishing');
 });
});
