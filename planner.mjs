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

export function draftFromText(lines, subjects) {
  const text = lines.join('\n').trim();
  const subject = subjects.find((item) => item.id !== general.id &&
    lines.some((line) => line.trim().toLowerCase() === item.name.toLowerCase()));
  const due = text.match(/\b(?:deadline|due|by|submit on)\b[\s:,-]*([^\n]*(?:\n[^\n]*)?)/i)?.[1] ?? '';
  const iso = due.match(/\b\d{4}-\d{2}-\d{2}\b/);
  const named = due.match(/\b([a-z]+)\s+(\d{1,2}),?\s+(\d{4})\b/i);
  const monthIndex = named ? monthNames.findIndex((month) =>
    month.toLowerCase() === named[1].toLowerCase() ||
    month.slice(0, 3).toLowerCase() === named[1].toLowerCase()) : -1;
  const proposedDate = iso?.[0] ?? (monthIndex >= 0
    ? named[3] + '-' + String(monthIndex + 1).padStart(2, '0') + '-' + named[2].padStart(2, '0') : '');
  const date = proposedDate && dateKey(parseDate(proposedDate)) === proposedDate ? proposedDate : '';
  const clock = date ? due.match(/\b(\d{1,2}):([0-5]\d)\s*(AM\b|PM\b)?/i) : null;
  const hour = clock ? Number(clock[1]) : -1;
  const period = clock?.[3]?.toUpperCase();
  const validHour = period ? hour >= 1 && hour <= 12 : hour >= 0 && hour <= 23;
  const time = clock && validHour
    ? String(period ? hour % 12 + (period === 'PM' ? 12 : 0) : hour).padStart(2, '0') + ':' + clock[2] : '';
  const title = lines.map((line) => line.trim()).find((line) => line &&
    !subjects.some((item) => line.toLowerCase() === item.name.toLowerCase()) &&
    !/^(deadline|due\b|submit\s+by\b|announcement\s*$)/i.test(line));
  return { ...blankTask, title: title?.slice(0, 200) ?? '', subject: subject?.id ?? general.id,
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
