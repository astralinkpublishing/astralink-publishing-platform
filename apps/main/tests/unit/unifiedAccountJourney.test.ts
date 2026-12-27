import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { User } from 'firebase/auth';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountDocumentReadState } from '../../src/components/common/AccountDocumentRow';
import { buildProjectJourneyCards, PublishingJourney } from '../../src/components/account/PublishingJourney';
import { PUBLISHING_PLANS } from '../../src/data/publishingData';
import { createInitialSafeDraft } from '../../src/lib/publishOnboarding';
import type { AccountOrderSummary } from '../../src/services/zohoPaymentsClient';

const account = { uid: 'account-one' } as User;
function render(selectedPlanId?: string, orders: AccountOrderSummary[] = []) {
  return renderToStaticMarkup(createElement(PublishingJourney, {
    user: account, selectedPlanId, plans: PUBLISHING_PLANS, orders,
    continuePublishing: () => {}, onActivity: () => {},
  }));
}
afterEach(() => vi.unstubAllGlobals());

describe('account publishing journey', () => {
  it('keeps a saved draft at Plan until an owned server record confirms progress', () => {
    const draft = { ...createInitialSafeDraft('orbit', account.uid), step: 'agreement' };
    vi.stubGlobal('window', { localStorage: { getItem: () => JSON.stringify(draft) } });
    const markup = render();
    expect(markup).toContain('Orbit');
    expect(markup).toContain('Request agreement');
    expect(markup).not.toContain('Proceed to payment');
    expect(markup).not.toContain('Open Author Portal');
  });

  it('does not show another browser user’s saved publishing draft', () => {
    const draft = createInitialSafeDraft('orbit', 'account-two');
    vi.stubGlobal('window', { localStorage: { getItem: () => JSON.stringify(draft) } });
    expect(render()).toBe('');
  });

  it('does not match an old paid order by plan name alone', () => {
    const order = { verified: true, orderType: 'plan', status: 'paid', planId: 'orbit', agreementId: 'old-agreement', intentRef: 'old-intent' } as AccountOrderSummary;
    const markup = render('orbit', [order]);
    expect(markup).toContain('Request agreement');
    expect(markup).not.toContain('Payment confirmed');
    expect(markup).not.toContain('Open Author Portal');
  });
});

describe('account document read feedback', () => {
  it('does not report an empty document list while agreements are loading', () => {
    expect(accountDocumentReadState('all', false, false, 'loading')).toEqual({ loading: true, invoiceUnavailable: false, agreementUnavailable: false });
  });
  it('keeps failed agreement reads separate from empty results', () => {
    expect(accountDocumentReadState('agreement', false, false, 'unavailable')).toEqual({ loading: false, invoiceUnavailable: false, agreementUnavailable: true });
  });
  it('does not block invoices on an unrelated agreement read', () => {
    expect(accountDocumentReadState('invoice', false, false, 'loading')).toEqual({ loading: false, invoiceUnavailable: false, agreementUnavailable: false });
  });
  it('does not block agreements on an unrelated invoice read', () => {
    expect(accountDocumentReadState('agreement', true, true, 'ready')).toEqual({ loading: false, invoiceUnavailable: false, agreementUnavailable: false });
  });
  it('preserves invoice errors and allows a confirmed empty state', () => {
    expect(accountDocumentReadState('all', false, true, 'ready').invoiceUnavailable).toBe(true);
    expect(accountDocumentReadState('all', false, false, 'ready')).toEqual({ loading: false, invoiceUnavailable: false, agreementUnavailable: false });
  });
});

describe('sandbox-zero journey alignment', () => {
  it('resolves sandbox-zero plan metadata and flags it as an internal test record', () => {
    const cards = buildProjectJourneyCards({
      plans: PUBLISHING_PLANS,
      orders: [],
      requests: [{
        agreementId: 'PUBREQ-ZERO-1',
        bookTitle: 'Sandbox Book',
        planName: 'Testing Plan',
        planId: 'sandbox-zero',
        status: 'received',
      }],
      intent: null,
      entitlement: null,
      workspace: null,
      balances: {},
    });
    expect(cards).toHaveLength(1);
    expect(cards[0].plan?.id).toBe('sandbox-zero');
    expect(cards[0].isInternalTestRecord).toBe(true);
  });
});
