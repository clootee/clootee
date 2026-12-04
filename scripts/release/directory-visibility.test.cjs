'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname, '../../projects/claude_hub/frontend/app.js'), 'utf8');
const options = source.slice(source.indexOf('function favDirOptions()'), source.indexOf('// 收藏夹里当前筛选中的目录'));
function list(mode, directories, sessions = []) {
  const roots = [{ id: 'used', name: 'Used' }, { id: 'empty', name: 'Empty' }];
  const context = { State: { listMode: mode, roots, sessions, running: new Set(), justFinished: new Set() },
    Page: { directories }, FDF_RUNNING_AT: 8.64e15, rootName: id => roots.find(r => r.id === id)?.name };
  vm.runInNewContext(options, context);
  return JSON.parse(JSON.stringify(context.favDirOptions()));
}
test('all directories includes empty registered roots and preserves page-wide counts', () => {
  const rows = list('all', [{ rootId: 'used', count: 37, running: 1, justFinished: 2, lastAt: 9 }]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].rootId, 'used');
  assert.equal(rows[0].count, 37);
  assert.equal(rows[0].lastAt, 8.64e15);
  assert.deepEqual(rows[1], { rootId: 'empty', name: 'Empty', count: 0, running: 0, justFinished: 0, lastAt: 0 });
});
test('a completely new installation exposes registered roots in registration order without creating sessions', () => {
  assert.deepEqual(list('all', []).map(r => r.rootId), ['used', 'empty']);
});
test('favorites only includes directories with favorite sessions', () => {
  assert.deepEqual(list('favorites', [{ rootId: 'used', count: 1, lastAt: 9 }]).map(r => r.rootId), ['used']);
  assert.equal(list('favorites', []).length, 0);
});
test('fallback session listing merges counts without duplicate roots', () => {
  const rows = list('all', [], [{ rootId: 'used', updatedAt: 4 }, { rootId: 'used', updatedAt: 8 }]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].rootId, 'used');
  assert.equal(rows[0].count, 2);
  assert.equal(rows[0].lastAt, 8);
});
test('selecting an empty directory binds the new conversation to that directory', async () => {
  let createdRoot;
  const context = { State: { favoritesOnly: true, roots: [{ id: 'empty' }], session: null },
    FavDir: { rootId: 'empty' }, MultiUi: { chooseSessionEngine: async () => 'codex' },
    closeDrawer() {}, resetSessionSearch() {}, focusTaskInputIfDesktop() {},
    createFavoriteDraftSession(root) { createdRoot = root; } };
  vm.runInNewContext(source.slice(source.indexOf('function favFilterRootId()'), source.indexOf('async function pickFavDir(')), context);
  vm.runInNewContext(source.slice(source.indexOf('async function newSession()'), source.indexOf('function isFavoriteDraftId(')), context);
  await context.newSession();
  assert.equal(createdRoot, 'empty');
});
