import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = ['site-theme.css', 'index.css']
  .map(file => readFileSync(new URL('../../src/' + file, import.meta.url), 'utf8'))
  .join('\n');
const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
const home = app.slice(app.indexOf('/* 2. HERO SECTION'), app.indexOf('/* 9. EDITORIAL FOOTER'));
const editorial = readFileSync(new URL('../../src/components/home/HomeEditorialSections.tsx', import.meta.url), 'utf8');
const footer = readFileSync(new URL('../../src/components/SiteFooter.tsx', import.meta.url), 'utf8');

function color(token: string): string {
  const match = css.match(new RegExp('--astral-' + token + ':\\s*(#[0-9A-Fa-f]{6})'));
  if (!match) throw new Error('Missing theme token: ' + token);
  return match[1];
}
function luminance(hex: string) {
  const rgb = hex.slice(1).match(/../g)!.map(c => parseInt(c, 16) / 255);
  const linear = rgb.map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}
function contrast(a: string, b: string) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

describe('Public publishing color system', () => {
  it('preserves the established brand and four canonical surfaces', () => {
    expect(color('navy')).toBe('#0A2A66');
    expect(color('copper')).toBe('#CE6C2F');
    expect(color('white')).toBe('#FFFFFF');
    expect(color('ivory')).toBe('#F8F6F1');
    expect(color('ice-tint')).toBe('#F5F8FC');
    expect(color('midnight')).toBe('#0D1B33');
  });

  it('preserves the signature aura, featured matte navy and editorial ivory footer', () => {
    expect(home).toContain('relative bg-celestial-aura text-astral-navy pt-24');
    expect(editorial).toContain('bg-astral-ice py-12');
    expect(editorial).toContain('bg-astral-ivory py-12');
    expect(editorial).toContain('bg-astral-mist py-12');
    expect(editorial).toContain('bg-matte-navy border-astral-copper-light/50 text-white');
    expect(home).not.toContain('bg-copper-metallic');
    expect(home).not.toContain('astral-home-featured-plan');
    expect(footer).toContain('bg-astral-ivory');
    expect(footer).toContain('bg-astral-midnight');
    expect(css).toContain('--astral-aura: linear-gradient(135deg, #E2EAF5 0%, #FFFFFF 48%, #F4DDC5 100%)');
    expect(css).toContain('background-image: var(--astral-matte-navy-gradient)');
    expect(css).toContain('background-image: var(--astral-copper-metallic)');
  });

  it('uses readable text and control contrast on the selected surfaces', () => {
    for (const surface of ['white', 'ivory', 'ice-tint']) {
      expect(contrast(color('navy'), color(surface))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color('slate'), color(surface))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color('copper-shadow'), color(surface))).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(color('white'), color('copper-hover'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('field-border'), color('ice-tint'))).toBeGreaterThanOrEqual(3);
    expect(contrast(color('on-dark-muted'), color('midnight'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('on-dark-muted'), color('deep-slate'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('copper-highlight'), color('deep-slate'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('copper-hover'), color('champagne'))).toBeGreaterThanOrEqual(4.5);
    expect(home + editorial).not.toContain('hover:bg-astral-copper text-white');
    expect(home.match(/placeholder:text-astral-slate\b/g)).toHaveLength(4);
    expect(home).not.toContain('placeholder:text-astral-slate/60');
  });
});
