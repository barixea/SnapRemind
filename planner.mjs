export const general = { id: 'general', name: 'General' };
export const emptyData = { tasks: [], subjects: [general], theme: null };
export const blankTask = { title: '', subject: general.id, date: '', time: '', notes: '', image: '', completed: false };
export const makeId = () => Date.now().toString(36) + Math.random().toString(36).slice(2);

export function dateKey(date) {
  const pad = (number) => String(number).padStart(2, '0');
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

export function parseDate(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function isOverdue(task, now = new Date()) {
  if (!task.date) return false;
  if (task.date !== dateKey(now)) return task.date < dateKey(now);
  if (!task.time) return false;
  const [hours, minutes] = task.time.split(':').map(Number);
  return hours * 60 + minutes < now.getHours() * 60 + now.getMinutes();
}

export function validateTask(task) {
  if (!task.title.trim()) return 'Enter a task title.';
  if (task.date && (!/^\d{4}-\d{2}-\d{2}$/.test(task.date) || dateKey(parseDate(task.date)) !== task.date)) {
    return 'Enter a valid date in YYYY-MM-DD format.';
  }
  if (task.time && (!task.date || !/^([01]\d|2[0-3]):[0-5]\d$/.test(task.time))) {
    return 'Enter a date and use HH:MM (24-hour time).';
  }
  return '';
}

export function formatDue(task) {
  if (!task.date) return 'No due date';
  const date = parseDate(task.date);
  const label = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  if (!task.time) return label;
  const [hour, minute] = task.time.split(':').map(Number);
  date.setHours(hour, minute);
  return label + ' \u00b7 ' + date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function monthDays(month) {
  const year = month.getFullYear();
  const index = month.getMonth();
  const offset = new Date(year, index, 1).getDay();
  const count = new Date(year, index + 1, 0).getDate();
  return Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, i) =>
    i >= offset && i < offset + count ? new Date(year, index, i - offset + 1) : null);
}

const monthNames = 'January February March April May June July August September October November December'.split(' ');
const deadlineMarker = String.raw`\b(?:(?:due(?:[ \t]+date)?|deadline)(?:[ \t]+(?:is|on|by))*|submit[ \t]+on|by)\b`;
const explicitDate = String.raw`(?:\d{4}-\d{2}-\d{2}|[a-z]+\.?[ \t]+\d{1,2},?[ \t]+\d{4})\b`;
const timePrefix = /^(?:[ \t]*(?:,[ \t]*)?(?:at\b[ \t]*|[ \t]+)|[ \t]*\n[ \t]*(?:at\b|(?:due[ \t]+)?time[ \t]*:)[ \t]*)/i;

function deadlineDate(value) {
  if (/^\d/.test(value)) return dateKey(parseDate(value)) === value ? value : '';
  const [, month, day, year] = value.match(/^([a-z]+)\.?[ \t]+(\d{1,2}),?[ \t]+(\d{4})$/i);
  const monthLabel = month.toLowerCase();
  const index = monthNames.findIndex((name) => name.toLowerCase() === monthLabel ||
    name.slice(0, 3).toLowerCase() === monthLabel || (name === 'September' && monthLabel === 'sept'));
  if (index < 0) return '';
  const key = year + '-' + String(index + 1).padStart(2, '0') + '-' + day.padStart(2, '0');
  return dateKey(parseDate(key)) === key ? key : '';
}

function deadlineTime(value) {
  const prefix = value.match(timePrefix);
  if (!prefix) return '';
  const clock = value.slice(prefix[0].length).trimStart()
    .match(/^(\d{1,2})(?::([0-5]\d))?(?![:\d])[ \t]*([ap]\.?[ \t]*m\b\.?)?/i);
  if (!clock || (!clock[2] && !clock[3])) return '';
  const hour = Number(clock[1]);
  if (clock[3] ? hour < 1 || hour > 12 : hour > 23) return '';
  const normalizedHour = clock[3]
    ? hour % 12 + (clock[3][0].toLowerCase() === 'p' ? 12 : 0)
    : hour;
  return String(normalizedHour).padStart(2, '0') + ':' + (clock[2] ?? '00');
}

export function draftFromText(lines, subjects) {
  const rows = lines.map((line) => line.trim()).filter(Boolean);
  const text = rows.join('\n');
  const subjectLabels = rows.map((row) => row.replace(/^(?:subject|course)\s*:\s*/i, '').toLowerCase());
  const subject = subjects.find((item) => item.id !== general.id && subjectLabels.includes(item.name.toLowerCase()));
  const deadline = new RegExp(deadlineMarker + String.raw`[\s:,\u2013\u2014-]*(` + explicitDate + ')', 'gi');
  const timesByDate = new Map();
  const deadlineValues = new Set();
  for (const match of text.matchAll(deadline)) {
    const date = deadlineDate(match[1]);
    if (!date) continue;
    const time = deadlineTime(text.slice(match.index + match[0].length));
    const times = timesByDate.get(date) ?? new Set();
    if (time) times.add(time);
    timesByDate.set(date, times);
    deadlineValues.add(match[1]);
  }

  const date = timesByDate.size === 1 ? timesByDate.keys().next().value : '';
  const times = timesByDate.get(date);
  const time = times?.size === 1 ? times.values().next().value : '';
  const labeledTitle = rows.find((row) => /^(?:task|assignment|title)\s*:\s*\S/i.test(row));
  const fallbackTitle = rows.find((row) =>
    !deadlineValues.has(row) &&
    !/^(?:(?:due|deadline|time|subject|course|posted|by|at)\b|submit\s+by\b|(?:class\s+)?announcement\s*[:.!]?$)/i.test(row) &&
    !subjects.some((item) => row.toLowerCase() === item.name.toLowerCase()));
  const title = (labeledTitle ?? fallbackTitle ?? '').replace(/^(?:task|assignment|title)\s*:\s*/i, '');
  return { ...blankTask, title: title.slice(0, 200), subject: subject?.id ?? general.id,
    date, time, notes: text.slice(0, 4000) };
}

export function reminderDate(task) {
  if (!task.date || !task.time || typeof task.reminder !== 'number') return null;
  const date = parseDate(task.date);
  const [hour, minute] = task.time.split(':').map(Number);
  date.setHours(hour, minute);
  if (task.reminder === 1440) {
    date.setDate(date.getDate() - 1);
    return date;
  }
  return new Date(date.getTime() - task.reminder * 60000);
}
