// Regression: one engine session keeps a single runtime entry.
// A session starts under its draft key while external posts address rootId:uuid. Saving the
// natural-id copy used to add a second entry sharing the task array, so lists showed twins.
// Data goes to a temporary directory; the real data folder is never touched.
'use strict';
const { test } = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clootee-twin-'));
process.env.CLOOTEE_DATA_DIR = dir;
const dist = path.resolve(__dirname, '../../projects/claude_hub/backend/dist');
const { SessionManager } = require(`${dist}/logic_realize/SessionManager`);
const { TaskQueue } = require(`${dist}/logic_realize/TaskQueue`);
const { Paths } = require(`${dist}/paths`);

test('one runtime entry per engine session', () => { try {
  const task = (id, at, status = 'done') => ({ id, prompt: id, status, createdAt: at });
  const draft = { id: 'root_t:draft-1', rootId: 'root_t', engine: 'claude', claudeSessionId: 'uuid-1',
    name: '', paused: false, createdAt: 1, updatedAt: 1, tasks: [task('a', 1)], messages: [] };
  SessionManager._live.set(draft.id, draft);

  // Natural and draft ids resolve to the same runtime key.
  assert.equal(SessionManager.liveId('root_t:uuid-1'), draft.id);
  assert.equal(SessionManager.liveId(draft.id), draft.id);
  assert.equal(SessionManager.liveId('root_t:unknown'), 'root_t:unknown');

  // Saving a copy fetched by natural id must not add an entry.
  const copy = SessionManager.getSession('root_t:uuid-1');
  assert.equal(copy.id, 'root_t:uuid-1');
  copy.tasks.push(task('b', 2));
  SessionManager.saveSession(copy);
  assert.deepEqual([...SessionManager._live.keys()], [draft.id]);
  assert.deepEqual(SessionManager._live.get(draft.id).tasks.map(t => t.id), ['a', 'b']);

  // Queue entry points addressed by natural id keep a single entry.
  SessionManager._live.get(draft.id).tasks.push(task('c', 3, 'pending'));
  TaskQueue.setHold('root_t:uuid-1', 'c', true);
  TaskQueue.updateTask('root_t:uuid-1', 'c', 'edited');
  assert.deepEqual([...SessionManager._live.keys()], [draft.id]);
  assert.equal(SessionManager._live.get(draft.id).tasks[2].prompt, 'edited');
  assert.equal(JSON.parse(fs.readFileSync(Paths.QUEUE_STATE_FILE, 'utf8')).length, 1);

  // Twins already in the snapshot merge on restore without losing or repeating tasks.
  const twin = (id, updatedAt, tasks) => ({ ...draft, id, updatedAt, tasks });
  fs.writeFileSync(Paths.QUEUE_STATE_FILE, JSON.stringify([
    twin('root_t:draft-1', 20, [task('a', 1), task('b', 2), task('d', 4, 'running')]),
    twin('root_t:uuid-1', 10, [task('a', 1), task('b', 2), task('c', 3)]),
    { ...draft, id: 'root_t:draft-2', claudeSessionId: '', tasks: [task('x', 1)] },
  ]));
  SessionManager._live.clear();
  const restored = SessionManager.restorePersisted();
  assert.deepEqual(restored.map(s => s.id), ['root_t:draft-1', 'root_t:draft-2']);
  assert.deepEqual(restored[0].tasks.map(t => t.id), ['a', 'b', 'c', 'd']);
  assert.equal(restored[0].tasks[3].status, 'stopped');
  assert.deepEqual([...SessionManager._live.keys()], ['root_t:draft-1', 'root_t:draft-2']);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
} });
