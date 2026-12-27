import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { resolveConfig } from 'vite';

test('mounted author and shared account sidebar use the same React runtime', async () => {
  const config = await resolveConfig({
    configFile: resolve('vite.author.config.mjs'),
    base: '/author-portal/',
  }, 'build', 'production');
  const lookup = config.createResolver();
  for (const id of ['react', 'react/jsx-runtime', 'react-dom/client']) {
    const fromPortal = await lookup(id, resolve('author/main.tsx'));
    const fromSidebar = await lookup(id, resolve('../main/src/components/account/UnifiedAccountSidebar.tsx'));
    assert.ok(fromPortal, id);
    assert.equal(fromSidebar, fromPortal, id);
  }
});
