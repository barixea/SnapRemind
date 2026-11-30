import { general, validateTask } from './planner.mjs';

const plannerFields = ['tasks', 'subjects', 'theme', 'schemaVersion', 'version'];

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readEntries(data, field) {
  if (!(field in data)) return [];

  const entries = data[field];
  if (!Array.isArray(entries)) throw new Error(`Saved ${field} must be an array.`);

  const ids = new Set();
  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id.trim()) {
      throw new Error(`An entry in saved ${field} is missing a valid ID.`);
    }
    if (ids.has(entry.id)) throw new Error(`Saved ${field} contain duplicate IDs.`);
    ids.add(entry.id);
  }
  return entries;
}

function normalizeTask(task, subjectIds) {
  const normalized = {
    ...task,
    subject: subjectIds.has(task.subject) ? task.subject : general.id,
    date: task.date ?? '',
    time: task.time ?? '',
    notes: task.notes ?? '',
    image: task.image ?? '',
    completed: task.completed ?? false,
    reminder: task.reminder ?? null,
  };

  for (const field of ['title', 'date', 'time', 'notes', 'image']) {
    if (typeof normalized[field] !== 'string') throw new Error(`A saved task has an invalid ${field}.`);
  }
  const validationError = validateTask(normalized);
  if (validationError) throw new Error(`A saved task is invalid. ${validationError}`);
  if (typeof normalized.completed !== 'boolean') throw new Error('A saved task has an invalid completion status.');
  const { reminder } = normalized;
  if (reminder !== null && (!Number.isSafeInteger(reminder) || reminder < 0)) {
    throw new Error('A saved task has an invalid reminder.');
  }
  return normalized;
}

export function parseSavedPlanner(saved) {
  const data = saved === null ? {} : JSON.parse(saved);
  if (!isRecord(data)) throw new Error('Saved planner must be an object.');

  // Leave an unknown schema in storage so a later save cannot replace it.
  if (('schemaVersion' in data && data.schemaVersion !== 1) || ('version' in data && data.version !== 1) ||
      (Object.keys(data).length > 0 && !plannerFields.some((field) => field in data))) {
    throw new Error('Saved planner uses an unsupported format.');
  }

  const theme = data.theme ?? null;
  if (theme !== null && theme !== 'light' && theme !== 'dark') throw new Error('Saved planner has an invalid theme.');

  const subjects = readEntries(data, 'subjects');
  for (const subject of subjects) {
    if (typeof subject.name !== 'string' || !subject.name.trim()) throw new Error('A saved subject has an invalid name.');
  }
  const subjectIds = new Set(subjects.map((subject) => subject.id));
  const tasks = readEntries(data, 'tasks').map((task) => normalizeTask(task, subjectIds));

  return { ...data, tasks, subjects: subjectIds.has(general.id) ? subjects : [{ ...general }, ...subjects], theme };
}
