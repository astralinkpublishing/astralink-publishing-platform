import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { HomeServices, HomeJourney, HomePublishedBooks, HomePlans, HomeTestimonials, HomeMoneyBackGuarantee, legacyHomeBooks, mergeHomeBooks, selectHomeBooks } from '../../src/components/home/HomeEditorialSections';
import { PUBLISHING_JOURNEY_STAGES } from '../../src/data/publishingJourney';
import { PUBLISHING_PLANS, PUBLISHING_SERVICES } from '../../src/data/publishingData';
import { parsePublicCatalogue } from '../../src/lib/authorCatalogue/publicCatalogueProjection';
import { readFileSync, statSync } from 'node:fs';

vi.mock('../../src/lib/authorCatalogue', () => ({
  authorReview: false, authorImage: (src: string) => src, loadAuthorCatalogue: vi.fn(),
}));

const onNavigate = () => {};
const catalogue = { plans: PUBLISHING_PLANS, loading: false, configured: false, source: 'fallback' as const, currencyCode: 'INR', missingVars: [], refresh: async () => {} };
describe('Signature editorial homepage', () => {
  it('presents the approved money-back guarantee and consistent public refund policy', () => {
    const html = renderToStaticMarkup(React.createElement(HomeMoneyBackGuarantee, { onNavigate }));
    expect(html).toContain('100% Money-Back Guarantee');
    expect(html).toContain('request a full refund within 15 days of purchase.');
    expect(html).toContain('href="/terms"');
    expect(html).toContain('data-guarantee-stamp="full"');
    expect(html).toContain('15 DAYS');
    expect(html).toContain('MONEY BACK');
    expect(html).toContain('GUARANTEE');
    const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
    expect(app.indexOf('<HomePlans ')).toBeLessThan(app.indexOf('<HomeMoneyBackGuarantee '));
    expect(app.indexOf('<HomeMoneyBackGuarantee ')).toBeLessThan(app.indexOf('<HomeTestimonials '));
    const policy = readFileSync(new URL('../../src/lib/refundPolicy.ts', import.meta.url), 'utf8');
    expect(policy).toContain('without administrative, payment gateway or production-stage deductions');
    for (const file of ['pages/TermsAndConditionsPage.tsx', 'components/EditorialModals.tsx']) {
      const source = readFileSync(new URL('../../src/' + file, import.meta.url), 'utf8');
      expect(source).toContain('{MONEY_BACK_REFUND}');
    }
  });
  it('uses the approved homepage hero headline and eyebrow without changing the existing calls to action', () => {
    const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
    const hero = app.split('aria-labelledby="home-hero-heading"')[1].split('</section>')[0];
    expect(hero).toContain('INDIA’S NEXT-GEN PUBLISHING PARTNER');
    expect(hero).toContain('Ready to hold your book?');
    expect(hero).toContain('Let’s publish it.');
    expect(hero).toContain("Bring your dream of becoming a published author to life with a team that cares about every page. Publish in paperback and eBook, distribute nationwide and globally on leading platforms, and retain 100% author rights and transparent royalties.");
    expect(hero).toContain('Publish your book');
    expect(hero).toContain('Explore plans');
    expect(hero).not.toContain('Your ownership.');
  });
  it('preserves all four publishing commitments including the money-back guarantee shield icon', () => {
    const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
    const section = app.split('aria-label="Publishing commitments"')[1].split('</section>')[0];
    for (const [value, label, icon] of [
      ['100%', 'Author copyright', 'copyright'],
      ['7–20', 'Typical working days, depending on format and approval', 'timeline'],
      ['Global', 'Distribution channels as included in your plan', 'distribution'],
    ]) expect(section).toContain("{ value: '" + value + "', label: '" + label + "', icon: '" + icon + "' }");
    expect(section).toContain('<AstralIcon name={item.icon} size={28} decorative');
    expect(section).toContain('<MoneyBackGuaranteeStamp compact');
    expect(section).toContain('100% Money-Back Guarantee');
    expect(section).toContain('lg:grid-cols-4');
  });
  it('shows the canonical service vocabulary without legacy decorative cards', () => {
    const html = renderToStaticMarkup(React.createElement(HomeServices, { onNavigate }));
    for (const service of PUBLISHING_SERVICES.slice(0, 6)) expect(html).toContain(service.title.replaceAll('&', '&amp;'));
    expect(html).toContain('Services depend on your selected publishing plan.');
    expect(html).not.toContain('bg-copper-metallic');
  });
  it('uses the same three stages as the full process page', () => {
    const html = renderToStaticMarkup(React.createElement(HomeJourney, { onNavigate }));
    expect(PUBLISHING_JOURNEY_STAGES.map(stage => stage.offset)).toEqual([0, 2, 4]);
    for (const stage of PUBLISHING_JOURNEY_STAGES) expect(html).toContain(stage.title);
    expect(html).toContain('Explore our publishing process');
  });
  it('selects at most three public covered books and offers directory navigation without inventing books', () => {
    const books = parsePublicCatalogue({ authors: [], books: [
      { id: 'book-a', title: 'A', authorName: 'Author A', cover: '/assets/a.png', published: true },
      { id: 'book-b', title: 'B', authorName: 'Author B', cover: '/assets/b.png', published: false },
      { id: 'book-c', title: 'C', authorName: 'Author C', cover: '' },
      { id: 'book-d', title: 'D', authorName: 'Author D', cover: '/assets/d.png' },
      { id: 'book-e', title: 'E', authorName: 'Author E', cover: '/assets/e.png' },
      { id: 'book-f', title: 'F', authorName: 'Author F', cover: '/assets/f.png' },
    ] }).books;
    expect(selectHomeBooks(books).map(book => book.id)).toEqual(['book-a', 'book-d', 'book-e']);
    const html = renderToStaticMarkup(React.createElement(HomePublishedBooks, { onNavigate }));
    expect(html).toContain('Explore our bookstore');
    expect(html).toContain('Our Published Books');
    expect(legacyHomeBooks()).toHaveLength(9);
    for (const book of legacyHomeBooks()) {
      expect(book.cover).toMatch(/\.webp$/);
      expect(book.srcSet).toContain('320w');
    }
    expect(html).toContain('Strategic Management for Modern Business');
  });
  it('uses the local optimized copy instead of a heavy live duplicate', () => {
    const legacy = legacyHomeBooks()[0];
    const live = parsePublicCatalogue({ authors: [], books: [{ id: 'live-a', title: legacy.title, authorName: legacy.authorName, cover: 'https://example.com/large.png', published: true }] }).books;
    const result = mergeHomeBooks(live);
    expect(result).toHaveLength(9);
    expect(result[0].cover).toBe(legacy.cover);
    expect(result[0].id).toBe('live-a');
  });
  it('verifies all cover variants and the overall byte budget', () => {
    let bytes = 0;
    for (const book of legacyHomeBooks()) {
      for (const width of [320, 640]) {
        const path = new URL('../../public/assets/home-portfolio/' + book.id + '-' + width + '.webp', import.meta.url);
        const size = statSync(path).size;
        expect(size).toBeLessThanOrEqual(width === 320 ? 75000 : 180000);
        expect(readFileSync(path).subarray(8, 12).toString()).toBe('WEBP');
        bytes += size;
      }
    }
    const html = renderToStaticMarkup(React.createElement(HomeTestimonials, { onNavigate }));
    const photos = [...html.matchAll(/src="(\/assets\/home-portfolio\/author-[^"]+\.webp)"/g)];
    expect(photos).toHaveLength(7);
    for (const photo of photos) {
      const size = statSync(new URL('../../public' + photo[1], import.meta.url)).size;
      expect(size).toBeLessThanOrEqual(25000);
      bytes += size;
    }
    expect(bytes).toBeLessThan(1250000);
  });
  it('restores the original seven author testimonial cards', () => {
    const html = renderToStaticMarkup(React.createElement(HomeTestimonials, { onNavigate }));
    expect(html).toContain('From Our Authors');
    expect(html).toContain('Dr. Priyanka Gaur');
    expect(html).toContain('Shalini Chauhan');
    expect(html.match(/<blockquote/g)).toHaveLength(7);
    expect(html).toContain('aria-label="author testimonials"');
    expect(html).toContain('data-author-pause-zone="true"');
    expect(html).not.toContain('Pause author testimonials');
    expect(html).not.toContain('Play author testimonials');
    expect(html).not.toContain('Next author testimonials');
    expect(html).not.toContain('Previous author testimonials');
  });
  it('preserves plan catalogue prices, format controls and purchase intent without invented discounts', () => {
    const clean = { ...catalogue, plans: catalogue.plans.map(plan => ({ ...plan, discountLabel: undefined })) };
    const html = renderToStaticMarkup(React.createElement(HomePlans, { catalogue: clean, onNavigate, onSelectPlan: () => {} }));
    for (const plan of clean.plans.filter(plan => plan.series === 'print')) {
      expect(html).toContain(plan.name);
      expect(html).toContain(plan.price);
      expect(html).toContain(plan.bestFor.replaceAll('&', '&amp;'));
      expect(html).toContain(plan.features[0].replaceAll('&', '&amp;'));
    }
    expect(html).toContain('Choose Galaxy');
    expect(html).toContain('Free enquiry');
    expect(html).toContain('View full plan details');
    expect(html).toContain('Paperback and eBook publishing');
    expect(html).not.toContain('30% off');
    const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
    expect(app).toContain('onSelectPlan={handleSelectPlanForPublish}');
    expect(app).toContain('onSubmit={handleHomeContactSubmit}');
    expect(app).toContain('<HeroEditorialPortrait />');
    expect(app).not.toContain('Introductory 30% Off');
  });
});
