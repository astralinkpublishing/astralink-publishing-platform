import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ProcessPage, JourneyCanvas } from '../../src/pages/ProcessPage';
import { INFINITY_PROCESS_STEPS, ELITE_PROCESS_STEPS } from '../../src/data/publishingData';

describe('Editorial publishing timeline', () => {
  const render = () => renderToStaticMarkup(React.createElement(ProcessPage, { onNavigate: () => {} }));
  it('shows six independent numbered steps with all existing details visible', () => {
    const html = render();
    expect(html).toContain('Your publishing journey.');
    expect(html.match(/data-process-step="/g)).toHaveLength(6);
    expect(html).not.toContain('<details');
    expect(html).not.toContain('<summary');
    for (const step of INFINITY_PROCESS_STEPS) {
      expect(html).toContain('Step ' + step.number);
      expect(html).toContain(step.description.replaceAll('&', '&amp;').replaceAll("'", '&#x27;').replaceAll('"', '&quot;'));
      for (const item of step.deliverables ?? []) expect(html).toContain(item.replaceAll('&', '&amp;').replaceAll("'", '&#x27;'));
    }
    expect(html).toContain('Explore plans');
    expect(html).toContain('Publish with us');
  });
  it('preserves eBook-specific descriptions, deliverables and estimated timing', () => {
    const html = renderToStaticMarkup(React.createElement(JourneyCanvas, { format: 'ebook' }));
    expect(html.match(/data-process-step="/g)).toHaveLength(6);
    expect(html).toContain('7–10');
    expect(html).not.toContain('12–20');
    for (const step of ELITE_PROCESS_STEPS) {
      expect(html).toContain(step.description.replaceAll('&', '&amp;').replaceAll("'", '&#x27;').replaceAll('"', '&quot;'));
      for (const item of step.deliverables ?? []) expect(html).toContain(item.replaceAll('&', '&amp;').replaceAll("'", '&#x27;'));
    }
    expect(ELITE_PROCESS_STEPS[0].description).not.toMatch(/₹/);
  });
  it('keeps both format controls, comparison, proof approval and quiet styling', () => {
    const html = render();
    for (const value of ['Paperback and eBook publishing', 'eBook only publishing', 'Compare publishing formats', 'final proof approval', '12–20']) expect(html).toContain(value);
    for (const value of ['bg-celestial-aura', 'bg-matte-navy', 'hover:-translate-y', '100% Proof Approval', 'Explore this stage']) expect(html).not.toContain(value);
  });
});
