import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PublishingTracker } from '../../src/components/publish/PublishingTracker';
import { canonicalDraftKey, readCanonicalSessionDraft, writeCanonicalSessionDraft } from '../../src/features/agreements/canonicalSessionDraft';

describe('Guided publishing', () => {
  it('has four stages and a single current step without inferring settlement from project access', () => {
    const html = renderToStaticMarkup(<PublishingTracker current="project" plan="Galaxy" signed />);
    expect(html.match(/<li /g)).toHaveLength(4);
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toContain('Galaxy');
    expect(html).not.toContain('Paid');
    expect(html).not.toContain('Published');
  });

  it('only shows the provided agreement action for a signed record', () => {
    const action = <button>Download PDF</button>;
    const render = (signed: boolean) => renderToStaticMarkup(
      <PublishingTracker current="payment" signed={signed} detail="Partially paid" download={action} />
    );
    expect(render(false)).not.toContain('Download PDF');
    expect(render(true)).toContain('Download PDF');
    expect(render(true)).toContain('Partially paid');
    expect(render(true)).not.toContain('>Paid<');
  });

  it('isolates drafts by author, origin and plan, strips private fields and enforces expiry', () => {
    const values = new Map<string,string>();
    const storage = {
      getItem: (key:string) => values.get(key) ?? null,
      setItem: (key:string, value:string) => { values.set(key,value); },
      removeItem: (key:string) => { values.delete(key); },
    };
    const key = canonicalDraftKey('author', 'https://example.invalid', 'orbit');
    const data = { planId:'orbit', name:'Demo', phone:'', title:'My book', language:'Hindi',
      genre:'', pages:'', requirements:'', usesPenName:false, penName:'', planComment:'',
      agreementComment:'', billingAddress:'excluded', token:'excluded' };
    expect(writeCanonicalSessionDraft(storage,key,data,100)).toBe(true);
    expect(values.get(key)).not.toContain('excluded');
    expect(readCanonicalSessionDraft(storage,key,110)?.title).toBe('My book');
    for (const other of [
      canonicalDraftKey('other','https://example.invalid','orbit'),
      canonicalDraftKey('author','https://other.invalid','orbit'),
      canonicalDraftKey('author','https://example.invalid','galaxy'),
    ]) expect(readCanonicalSessionDraft(storage,other,110)).toBeNull();
    expect(readCanonicalSessionDraft(storage,key,100+7200000)).toBeNull();
  });
});
