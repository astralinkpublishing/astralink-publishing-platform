import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  DEFAULT_SHELL_PREF,
  DirectoryScrollMemory,
  SHELL_PREF_KEY,
  SIDEBAR_DIMENSIONS,
  SIDEBAR_TIMINGS,
  isDirectoryRoute,
  parseAndMigrateShellPref,
  readShellPref,
  toggleFocusModePref,
  togglePinModePref,
  transitionSidebarMode,
  writeShellPref,
} from '../src/app/shellNavigation.ts';

describe('Adaptive Sidebar — 3-mode state & safe preference migration', () => {
  it('defaults fresh sessions to Auto Rail (56px collapsed -> 224px expanded)', () => {
    assert.equal(DEFAULT_SHELL_PREF.mode, 'auto');
    assert.equal(SIDEBAR_DIMENSIONS.collapsedWidthPx, 56);
    assert.equal(SIDEBAR_DIMENSIONS.expandedWidthPx, 224);
    assert.equal(SIDEBAR_TIMINGS.hoverEnterDelayMs, 150);
    assert.equal(SIDEBAR_TIMINGS.hoverExitDelayMs, 300);
    assert.equal(SIDEBAR_TIMINGS.transitionMs, 200);
    assert.equal(SIDEBAR_TIMINGS.menuHoverMs, 150);
    assert.deepEqual(parseAndMigrateShellPref(null), DEFAULT_SHELL_PREF);
    assert.deepEqual(parseAndMigrateShellPref('not-json'), DEFAULT_SHELL_PREF);
  });

  it('migrates legacy v1 preferences safely without data loss', () => {
    assert.equal(parseAndMigrateShellPref(JSON.stringify({ mode: 'expanded' })).mode, 'pinned');
    assert.equal(parseAndMigrateShellPref(JSON.stringify({ mode: 'rail' })).mode, 'auto');
    assert.equal(parseAndMigrateShellPref(JSON.stringify({ mode: 'auto' })).mode, 'auto');
    assert.equal(parseAndMigrateShellPref(JSON.stringify({ mode: 'hidden' })).mode, 'focus');
    assert.equal(parseAndMigrateShellPref(JSON.stringify({ mode: 'unknown' })).mode, 'auto');
  });

  it('persists preferences cleanly and restores previous visible mode when exiting Focus Mode', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };

    const pinned = togglePinModePref(DEFAULT_SHELL_PREF);
    assert.equal(pinned.mode, 'pinned');
    writeShellPref(pinned, storage);
    assert.equal(map.has(SHELL_PREF_KEY), true);
    assert.equal(readShellPref(storage).mode, 'pinned');

    const focused = toggleFocusModePref(pinned);
    assert.equal(focused.mode, 'focus');
    assert.equal(focused.lastVisibleMode, 'pinned');

    const restored = toggleFocusModePref(focused);
    assert.equal(restored.mode, 'pinned');

    const unpinned = togglePinModePref(restored);
    assert.equal(unpinned.mode, 'auto');

    const focusFromAuto = transitionSidebarMode(unpinned, 'focus');
    assert.equal(toggleFocusModePref(focusFromAuto).mode, 'auto');
  });
});

describe('DirectoryScrollMemory — smooth restoration without tab jumps', () => {
  it('saves directory scroll positions and restores them when returning from a record', () => {
    const memory = new DirectoryScrollMemory(10);
    assert.equal(isDirectoryRoute('authors', ''), true);
    assert.equal(isDirectoryRoute('authors', 'enquiries'), true);
    assert.equal(isDirectoryRoute('authors', 'DEMO-A01'), false);
    assert.equal(isDirectoryRoute('books', 'inventory'), true);
    assert.equal(isDirectoryRoute('books', 'DEMO-P01'), false);

    memory.save('authors', '', 640);
    assert.equal(memory.get('authors', ''), 640);

    // Entering a record scrolls smoothly to top
    const enterRecord = memory.resolveNavigation(
      { route: 'authors', selected: '' },
      { route: 'authors', selected: 'DEMO-A01' },
      false,
    );
    assert.deepEqual(enterRecord, { type: 'top', top: 0, behavior: 'smooth' });

    // Switching tabs within the same record does NOT jump scroll
    const sameRecord = memory.resolveNavigation(
      { route: 'authors', selected: 'DEMO-A01' },
      { route: 'authors', selected: 'DEMO-A01' },
      false,
    );
    assert.equal(sameRecord.type, 'none');

    // Returning back to directory restores saved scroll position
    const backToDir = memory.resolveNavigation(
      { route: 'authors', selected: 'DEMO-A01' },
      { route: 'authors', selected: '' },
      false,
    );
    assert.deepEqual(backToDir, { type: 'restore', top: 640, behavior: 'smooth' });

    // Respects prefers-reduced-motion
    const reducedBack = memory.resolveNavigation(
      { route: 'authors', selected: 'DEMO-A01' },
      { route: 'authors', selected: '' },
      true,
    );
    assert.deepEqual(reducedBack, { type: 'restore', top: 640, behavior: 'auto' });
  });
});

describe('AdminShell & CSS structural guardrails', () => {
  it('preloads original brand SVG assets in index.html', () => {
    const html = readFileSync('index.html', 'utf8');
    assert.match(html, /rel="preload"[^>]*href="\.\/brand\/astralink-rail-icon\.svg"/);
    assert.match(html, /rel="preload"[^>]*href="\.\/brand\/astralink-horizontal\.svg"/);
  });

  it('removes Admin workspace subtitle and permanent quick-action sidebar rows', () => {
    const shell = readFileSync('src/app/AdminShell.tsx', 'utf8');
    assert.equal(shell.includes('Admin workspace'), false);
    assert.equal(shell.includes('ds-sidebar-quick'), false);
    assert.equal(shell.includes('quickCreateOpen'), false);
    assert.equal(shell.includes('Connected apps'), true);
    assert.equal(shell.includes('Astralink Store'), true);
    assert.equal(shell.includes('Zoho Books'), true);
    assert.equal(shell.includes('Medusa Admin'), true);
  });

  it('removes conflicting Authors and Projects route-specific sidebar overrides in workspace.css', () => {
    const css = readFileSync('src/styles/workspace.css', 'utf8');
    assert.equal(/\[data-route="authors"\]\s+\.sidebar/.test(css), false);
    assert.equal(/\[data-route="projects"\]\s+\.sidebar/.test(css), false);
    assert.equal(css.includes('ds-brand-compact-img'), false);
  });
});
