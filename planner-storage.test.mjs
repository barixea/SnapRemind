import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSavedPlanner } from './planner-storage.mjs';
import { general } from './planner.mjs';

test('starts an empty planner on first launch or from an empty v1 object', () => {
  const empty = { tasks: [], subjects: [general], theme: null };
  assert.deepEqual(parseSavedPlanner(null), empty);
  assert.deepEqual(parseSavedPlanner('{}'), empty);
});

test('preserves valid tasks, subjects, theme and extra fields across a round trip', () => {
  const saved = {
    tasks: [{
      id: 'scanned-task', title: 'Submit the project', subject: 'class', date: '2026-12-08', time: '23:59',
      notes: 'Upload the PDF', image: 'file:///data/user/0/snapremind/files/announcements/scanned-task.jpg',
      completed: true, reminder: 0, source: 'image',
    }],
    subjects: [general, { id: 'class', name: 'Mobile Development', color: '#5533aa' }],
    theme: 'dark',
    extra: { retained: true },
  };
  const loaded = parseSavedPlanner(JSON.stringify(saved));
  assert.deepEqual(loaded, saved);
  assert.deepEqual(parseSavedPlanner(JSON.stringify(loaded)), saved);
});

test('fills missing optional fields and assigns General when a subject is unavailable', () => {
  const loaded = parseSavedPlanner(JSON.stringify({ tasks: [
    { id: 'manual', title: 'Pick up supplies' },
    { id: 'scanned', title: 'Read the notice', subject: 'unknown', date: '2026-12-08', image: 'content://notice' },
  ] }));
  const defaults = { subject: 'general', date: '', time: '', notes: '', image: '', completed: false, reminder: null };
  assert.deepEqual(loaded, {
    tasks: [
      { id: 'manual', title: 'Pick up supplies', ...defaults },
      { id: 'scanned', title: 'Read the notice', ...defaults, date: '2026-12-08', image: 'content://notice' },
    ],
    subjects: [general],
    theme: null,
  });
});

test('retains custom subjects while adding a missing General category', () => {
  const subject = { id: 'class', name: 'Mobile Development' };
  const loaded = parseSavedPlanner(JSON.stringify({ subjects: [subject], theme: 'light' }));
  assert.deepEqual(loaded, { tasks: [], subjects: [general, subject], theme: 'light' });
});

test('rejects malformed JSON or an unsupported schema without supplying a blank planner', () => {
  assert.throws(() => parseSavedPlanner('{'), SyntaxError);
  assert.throws(() => parseSavedPlanner('null'), /must be an object/);
  assert.throws(() => parseSavedPlanner('[]'), /must be an object/);
  assert.throws(() => parseSavedPlanner('{"projects":[]}'), /unsupported format/);
  assert.throws(() => parseSavedPlanner('{"schemaVersion":2,"tasks":[]}'), /unsupported format/);
  assert.throws(() => parseSavedPlanner('{"version":2,"subjects":[]}'), /unsupported format/);
});

test('rejects malformed collections and records instead of silently discarding entries', () => {
  const task = { id: 'task', title: 'Test' };
  assert.throws(() => parseSavedPlanner('{"tasks":null}'), /must be an array/);
  assert.throws(() => parseSavedPlanner('{"subjects":{}}'), /must be an array/);
  assert.throws(() => parseSavedPlanner('{"tasks":[{"title":"Test"}]}'), /valid ID/);
  assert.throws(() => parseSavedPlanner(JSON.stringify({ tasks: [task, task] })), /duplicate IDs/);
  assert.throws(() => parseSavedPlanner(JSON.stringify({ subjects: [{ id: 'class' }] })), /invalid name/);
  assert.throws(() => parseSavedPlanner(JSON.stringify({ tasks: [{ ...task, time: '09:00' }] })), /saved task is invalid/);
  assert.throws(() => parseSavedPlanner(JSON.stringify({ tasks: [{ ...task, reminder: -10 }] })), /invalid reminder/);
});
