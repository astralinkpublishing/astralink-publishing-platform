import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ASTRALINK_TOKENS } from '../src/design-system/tokens.ts';

const ROOT = process.cwd();
const TOKENS_CSS = fs.readFileSync(path.join(ROOT, 'src/styles/design-tokens.css'), 'utf8');

function extractCssVar(css: string, tokenName: string): string | null {
  const escaped = tokenName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*:\\s*([^;]+);`));
  return match ? match[1].trim() : null;
}

test('AUDS color, spacing, radius, and motion tokens match design-tokens.css', () => {
  for (const color of ASTRALINK_TOKENS.colors) {
    assert.equal(
      extractCssVar(TOKENS_CSS, color.token)?.toUpperCase(),
      color.hex.toUpperCase(),
      `Token ${color.token} should match ${color.hex}`,
    );
  }

  for (const sp of ASTRALINK_TOKENS.spacing) {
    assert.equal(
      extractCssVar(TOKENS_CSS, sp.token),
      sp.value,
      `Spacing token ${sp.token} should match ${sp.value}`,
    );
  }

  for (const radius of ASTRALINK_TOKENS.radii) {
    assert.equal(
      extractCssVar(TOKENS_CSS, radius.token),
      radius.value,
      `Radius token ${radius.token} should match ${radius.value}`,
    );
  }

  for (const motion of ASTRALINK_TOKENS.motion) {
    assert.equal(
      extractCssVar(TOKENS_CSS, motion.token),
      motion.value,
      `Motion token ${motion.token} should match ${motion.value}`,
    );
  }
});

test('AUDS reduced-motion overrides cover all motion tokens', () => {
  assert.match(TOKENS_CSS, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(TOKENS_CSS, /\[data-motion="reduced"\]/);
  for (const motion of ASTRALINK_TOKENS.motion) {
    const zeroOccurrences = (
      TOKENS_CSS.match(new RegExp(`${motion.token}\\s*:\\s*0ms;`, 'g')) ?? []
    ).length;
    assert.ok(
      zeroOccurrences >= 2,
      `${motion.token} must be zeroed in both prefers-reduced-motion and [data-motion="reduced"]`,
    );
  }
});

test('AUDS strict no vibe-coded promotional phrases guardrail across UI source', () => {
  const banned = [
    /your publishing journey starts here/i,
    /everything you need in one place/i,
    /seamlessly manage your workflow/i,
    /a smarter way to publish/i,
    /your all-in-one publishing workspace/i,
    /streamline your publishing experience/i,
    /powered by intelligent workflows/i,
    /welcome to your command center/i,
    /designed for effortless productivity/i,
  ];

  const filesToScan = [
    'src/app/App.tsx',
    'src/app/AdminShell.tsx',
    'src/features/dashboard/Dashboard.tsx',
    'src/features/projects/ProjectsWorkspace.tsx',
    'src/features/portal/AuthorPortal.tsx',
    'src/features/royalties/RoyaltiesWorkspace.tsx',
    'src/features/royalties/AuthorMyRoyaltiesView.tsx',
    'src/features/design-system/DesignSystemGallery.tsx',
  ];

  for (const rel of filesToScan) {
    const source = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const pattern of banned) {
      assert.equal(
        pattern.test(source),
        false,
        `Found banned promotional phrase (${pattern}) in ${rel}`,
      );
    }
  }
});

test('AUDS permanent design docs and AGENTS.md guidance exist', () => {
  const designSystemDoc = fs.readFileSync(path.join(ROOT, 'docs/DESIGN_SYSTEM.md'), 'utf8');
  const designRulesDoc = fs.readFileSync(path.join(ROOT, 'docs/DESIGN_RULES.md'), 'utf8');
  const agentsDoc = fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8');

  assert.match(designSystemDoc, /Astralink Unified Design System/);
  assert.match(designRulesDoc, /Strict No Vibe-Coded Text Policy/);
  assert.match(agentsDoc, /docs\/DESIGN_SYSTEM\.md/);
  assert.match(agentsDoc, /docs\/DESIGN_RULES\.md/);
});
