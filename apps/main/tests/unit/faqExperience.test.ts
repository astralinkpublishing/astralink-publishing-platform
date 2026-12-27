import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FAQ_CATEGORIES } from '../../src/data/publishingData';
import { FAQ_TOTAL, FAQ_TOPIC_LABELS, searchFAQs } from '../../src/lib/faqSearch';
import { FaqPage } from '../../src/pages/FaqPage';

const ids = (query: string, category = 'all') => searchFAQs(query, category).flatMap(group => group.items.map(item => item.qNum));

describe('FAQ Help Center', () => {
  it('preserves all 38 unique questions in seven categories and derives the count', () => {
    expect(FAQ_TOTAL).toBe(38);
    expect(FAQ_CATEGORIES).toHaveLength(7);
    expect(new Set(ids('')).size).toBe(FAQ_TOTAL);
    expect(Object.keys(FAQ_TOPIC_LABELS)).toHaveLength(7);
  });
  it('filters categories and handles empty or whitespace-only queries', () => {
    expect(ids('  ', 'getting-started')).toEqual(['Q01','Q02','Q03','Q04','Q05','Q06']);
    expect(ids('not-a-real-faq-token-xyz')).toEqual([]);
    expect(ids('isbn', 'getting-started')).not.toContain('Q24');
  });
  it('supports case-insensitive, multiword, synonym and question-ID searches', () => {
    expect(ids('ISBN')).toContain('Q24');
    expect(ids('how long')).toContain('Q13');
    expect(ids('tax')).toContain('Q08');
    expect(ids('shipping')).toContain('Q22');
    expect(ids('payout')).toContain('Q21');
    expect(ids('Q37')).toEqual(['Q37']);
  });
  it('renders the approved heading, search label, accessible topics and native accordions', () => {
    const html = renderToStaticMarkup(React.createElement(FaqPage, { onNavigate: () => {} }));
    expect(html).toContain('How can we help?');
    expect(html).toContain('Everything you need to know about your publishing journey.');
    expect(html).toContain('Search frequently asked questions');
    expect(html).toContain('aria-pressed="true"');
    expect(html.match(/<details/g)).toHaveLength(6);
    expect(html).toContain('<summary');
    expect(html).toContain('All topics');
    expect(html).toContain('Still have a question?');
    expect(html).not.toContain('bg-celestial-aura');
  });
});
