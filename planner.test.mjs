import assert from 'node:assert/strict';
import test from 'node:test';
import { draftFromText, general, validateTask } from './planner.mjs';

const mobDev = { id: 'mobdev', name: 'Mobile App Development' };
const subjects = [general, mobDev];

test('drafts a task from a labeled announcement with a wrapped PM time', () => {
  const draft = draftFromText([
    'Class announcement', 'Course: Mobile App Development', 'Task: Submit UI wireframes',
    'Due date is December 8, 2026 at', '11:59 p.m.', 'Upload the PDF to the class portal.',
  ], subjects);
  assert.equal(draft.title, 'Submit UI wireframes');
  assert.equal(draft.subject, mobDev.id);
  assert.equal(draft.date, '2026-12-08');
  assert.equal(draft.time, '23:59');
  assert.match(draft.notes, /Upload the PDF/);
  assert.equal(validateTask(draft), '');
});

test('handles noon, midnight, hour-only AM/PM, and 24-hour clock times', () => {
  for (const [source, expected] of [
    ['12:30 AM', '00:30'], ['12:30 PM', '12:30'], ['5 PM', '17:00'], ['19:45', '19:45'],
  ]) {
    const draft = draftFromText(['Submit the report', 'Submit by 2026-12-08 at ' + source], subjects);
    assert.equal(draft.time, expected);
  }
});

test('keeps the time blank when nearby text contains an unrelated clock', () => {
  const draft = draftFromText([
    'Submit the report', 'Deadline: December 8, 2026', 'Office hours at 3:00 PM',
  ], subjects);
  assert.equal(draft.date, '2026-12-08');
  assert.equal(draft.time, '');
  assert.equal(validateTask({ ...draft, time: '17:00' }), '');
});

test('ignores invalid dates and times and leaves conflicting deadlines for review', () => {
  assert.equal(draftFromText(['Due: February 30, 2026'], subjects).date, '');
  assert.equal(draftFromText(['Due: 2026-12-08 at 12:75 PM'], subjects).time, '');
  assert.equal(draftFromText(['Due: 2026-12-08 at 25:30'], subjects).time, '');
  assert.equal(draftFromText(['Due: 2026-12-08', 'Deadline: 2026-12-09'], subjects).date, '');
  const conflictingTimes = draftFromText(['Due: 2026-12-08 at 5 PM', 'Deadline: 2026-12-08 at 6 PM'], subjects);
  assert.equal(conflictingTimes.date, '2026-12-08');
  assert.equal(conflictingTimes.time, '');
});

test('skips a byline and retains the deadline after it', () => {
  const draft = draftFromText([
    'Posted by Instructor', 'UI WIREFRAMES', 'Submit by Dec. 8, 2026', 'Time: 5:00 PM',
  ], subjects);
  assert.equal(draft.title, 'UI WIREFRAMES');
  assert.equal(draft.subject, general.id);
  assert.equal(draft.date, '2026-12-08');
  assert.equal(draft.time, '17:00');
});

test('an unreadable image starts an empty draft for manual review', () => {
  const draft = draftFromText([' ', '\t'], subjects);
  assert.equal(draft.title, '');
  assert.equal(draft.date, '');
  assert.equal(draft.time, '');
  assert.equal(draft.notes, '');
});
