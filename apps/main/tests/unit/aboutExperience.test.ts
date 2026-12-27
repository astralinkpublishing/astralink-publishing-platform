import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AboutPage } from '../../src/pages/AboutPage';
import { PUBLISHING_SERVICES } from '../../src/data/publishingData';

vi.mock('../../src/lib/authorCatalogue', () => ({
  authorReview: false, authorImage: (value: string) => value, loadAuthorCatalogue: vi.fn(),
}));

describe('About page editorial experience', () => {
  const html = () => renderToStaticMarkup(React.createElement(AboutPage, { onNavigate: () => {} }));
  it('retains the approved brand story and seven canonical services', () => {
    const result = html();
    expect(result).toContain('Every story deserves');
    expect(result).toContain('to be heard.');
    expect(result).toContain('Jaipur, India');
    expect(PUBLISHING_SERVICES).toHaveLength(7);
    for (const service of PUBLISHING_SERVICES) {
      expect(result).toContain(service.title.replaceAll('&', '&amp;'));
    }
  });
  it('uses accessible sections and keeps author rights and plan-specific earnings explicit', () => {
    const result = html();
    expect(result.match(/<h1/g)).toHaveLength(1);
    expect(result).toContain('What we believe');
    expect(result).toContain('Our commitment to authors');
    expect(result).toContain('net profit or net revenue');
    expect(result).toContain('Inclusions depend on your selected plan.');
    expect(result).toContain('Meet our authors');
    expect(result).toContain('Publish with us');
  });
  it('removes legacy decoration, stale prices and fake catalogue content', () => {
    const result = html();
    expect(result).not.toContain('bg-celestial-aura');
    expect(result).not.toContain('bg-copper-metallic');
    expect(result).not.toContain('astral-section-shell');
    expect(result).not.toContain('₹999');
    expect(result).not.toContain('Pillar 01');
    expect(result).not.toContain('prod_preview_');
  });
});
