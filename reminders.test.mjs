import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDue, reminderDate } from './planner.mjs';
import { createReminderService } from './reminder-scheduling.mjs';

const now = new Date(2026, 11, 8, 10).getTime();
const granted = { granted: true, canAskAgain: true };
const denied = { granted: false, canAskAgain: false };
const task = { id: 'one', title: 'Submit report', date: '2026-12-08', time: '11:00', reminder: 0 };

function queuedReminder(value = task, overrides = {}) {
  return {
    identifier: 'task-' + value.id,
    content: { title: value.title, body: 'Due ' + formatDue(value) },
    trigger: { type: 'date', channelId: 'deadlines', value: reminderDate(value).getTime(), repeats: false },
    ...overrides,
  };
}

function makeService(queued = []) {
  const pending = new Map(queued.map((item) => [item.identifier, item]));
  const calls = [];
  const saved = new Map();
  const state = {
    channel: { importance: 3 },
    permission: granted,
    promptResult: granted,
    rejectSchedule: false,
    rejectCancellation: false,
    rejectList: false,
    rejectPermission: false,
    rejectRetryWrite: false,
  };
  const notifications = {
    AndroidImportance: { NONE: 0, DEFAULT: 3 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
    getNotificationChannelAsync: async (identifier) => {
      calls.push(['get-channel', identifier]);
      return state.channel;
    },
    setNotificationChannelAsync: async (identifier, channel) => {
      calls.push(['set-channel', identifier]);
      state.channel = channel;
      return channel;
    },
    getPermissionsAsync: async () => {
      calls.push(['permission']);
      if (state.rejectPermission) throw Error('permission read failed');
      return state.permission;
    },
    requestPermissionsAsync: async () => {
      calls.push(['prompt']);
      state.permission = state.promptResult;
      return state.permission;
    },
    getAllScheduledNotificationsAsync: async () => {
      if (state.rejectList) throw Error('list failed');
      return [...pending.values()];
    },
    cancelScheduledNotificationAsync: async (identifier) => {
      calls.push(['cancel', identifier]);
      if (state.rejectCancellation) throw Error('cancel failed');
      pending.delete(identifier);
    },
    scheduleNotificationAsync: async ({ identifier, content, trigger }) => {
      calls.push(['schedule', identifier]);
      // Expo Android persists the request even if installing the alarm fails.
      pending.set(identifier, {
        identifier,
        content,
        trigger: { type: trigger.type, channelId: trigger.channelId, value: trigger.date.getTime() },
      });
      if (state.rejectSchedule) throw Error('schedule failed');
      return identifier;
    },
  };
  const storage = {
    getItem: async (key) => saved.get(key) ?? null,
    setItem: async (key, value) => {
      if (state.rejectRetryWrite) throw Error('retry write failed');
      saved.set(key, value);
    },
  };
  const restart = () => createReminderService(notifications, 'android', storage, () => now);
  return {
    ...restart(),
    restart,
    calls,
    pending,
    state,
    mutations: () => calls.filter(([kind]) => kind === 'schedule' || kind === 'cancel'),
  };
}

test('creates the Android channel before prompting and respects canAskAgain', async () => {
  const service = makeService();
  service.state.channel = null;
  service.state.permission = { ...denied, canAskAgain: true };
  assert.equal(await service.readReminderPermission({ request: true }), true);
  assert.deepEqual(service.calls.map(([kind]) => kind), ['get-channel', 'set-channel', 'permission', 'prompt']);
  service.calls.length = 0;
  service.state.permission = denied;
  assert.equal(await service.readReminderPermission({ request: true }), false);
  assert.deepEqual(service.calls.map(([kind]) => kind), ['get-channel', 'permission']);
});

test('reconciliation never prompts and reports app or channel denial', async () => {
  const service = makeService([queuedReminder()]);
  service.state.permission = { ...denied, canAskAgain: true };
  const deniedResult = await service.reconcileReminders([task]);
  assert.deepEqual(deniedResult.statuses.get(task.id), { state: 'unavailable' });
  assert.equal(deniedResult.allSucceeded, true);
  assert.deepEqual(service.mutations(), [['cancel', 'task-one']]);
  assert.equal(service.calls.some(([kind]) => kind === 'prompt'), false);

  service.state.permission = granted;
  service.state.channel = { importance: 0 };
  const blockedResult = await service.reconcileReminders([task]);
  assert.deepEqual(blockedResult.statuses.get(task.id), { state: 'unavailable' });
  assert.equal(service.pending.size, 0);
});

test('retains a legacy Android date trigger and replaces it once when the task changes', async () => {
  const service = makeService([queuedReminder()]);
  const unchanged = await service.reconcileReminders([task]);
  assert.deepEqual(unchanged.statuses.get(task.id), { state: 'scheduled', time: reminderDate(task).getTime() });
  assert.deepEqual(service.mutations(), []);

  const changed = { ...task, time: '12:00', title: 'Submit edited report' };
  const updated = await service.reconcileReminders([changed]);
  const time = reminderDate(changed).getTime();
  assert.deepEqual(updated.statuses.get(task.id), { state: 'scheduled', time });
  assert.deepEqual(service.pending.get('task-one').content.data, { snapRemindReminderAt: time });
  assert.deepEqual(service.mutations(), [['cancel', 'task-one'], ['schedule', 'task-one']]);
  await service.reconcileReminders([changed]);
  assert.equal(service.mutations().length, 2);
});

test('uses the saved trigger metadata when Expo omits the date and replaces a conflicting native date', async () => {
  const matching = queuedReminder();
  const time = reminderDate(task).getTime();
  matching.content.data = { snapRemindReminderAt: time };
  matching.trigger = { type: 'unknown' };
  const service = makeService([matching]);
  await service.reconcileReminders([task]);
  assert.deepEqual(service.mutations(), []);

  matching.trigger = { type: 'date', value: time + 60000 };
  await service.reconcileReminders([task]);
  assert.deepEqual(service.mutations(), [['cancel', 'task-one'], ['schedule', 'task-one']]);
});

test('removes disabled, completed, deleted, changed, and invalid reminders within the app namespace', async () => {
  const tasks = [
    { ...task, id: 'disabled', reminder: null },
    { ...task, id: 'completed', completed: true },
    { ...task, id: 'expired', time: '10:00' },
    { ...task, id: 'invalid', date: '2026-02-30' },
    { ...task, id: 'invalid-time', time: '25:00' },
  ];
  const service = makeService([
    ...tasks.map(({ id }) => queuedReminder({ ...task, id })),
    queuedReminder({ ...task, id: 'deleted' }),
    { identifier: 'other-notification' },
  ]);
  const result = await service.reconcileReminders(tasks);
  assert.equal(result.statuses.has('disabled'), false);
  assert.equal(result.statuses.has('completed'), false);
  assert.deepEqual(result.statuses.get('expired'), { state: 'expired' });
  assert.deepEqual(result.statuses.get('invalid'), { state: 'unscheduled' });
  assert.deepEqual(result.statuses.get('invalid-time'), { state: 'unscheduled' });
  assert.deepEqual([...service.pending.keys()], ['other-notification']);
  assert.equal(result.allSucceeded, true);
});

test('preserves a matching delayed Android alarm and never creates an expired one', async () => {
  const delayed = { ...task, time: '09:59' };
  const expired = { ...delayed, id: 'never-scheduled' };
  const service = makeService([queuedReminder(delayed)]);

  const result = await service.reconcileReminders([delayed, expired]);
  assert.deepEqual(result.statuses.get(delayed.id), { state: 'expired' });
  assert.deepEqual(result.statuses.get(expired.id), { state: 'expired' });
  assert.deepEqual(service.mutations(), []);
  assert.deepEqual([...service.pending.keys()], ['task-one']);

  service.state.permission = denied;
  await service.reconcileReminders([delayed, expired]);
  assert.deepEqual(service.mutations(), [['cancel', 'task-one']]);
  assert.equal(service.pending.size, 0);
});

test('cleans up a failed Android registration and retries on the next check', async () => {
  const service = makeService();
  service.state.rejectSchedule = true;
  const result = await service.reconcileReminders([task]);
  assert.deepEqual(result.statuses.get(task.id), { state: 'unscheduled' });
  assert.equal(result.allSucceeded, false);
  assert.deepEqual(service.mutations(), [['schedule', 'task-one'], ['cancel', 'task-one']]);
  assert.equal(service.pending.size, 0);

  service.state.rejectSchedule = false;
  const retry = await service.reconcileReminders([task]);
  assert.equal(retry.allSucceeded, true);
  assert.equal(retry.statuses.get(task.id).state, 'scheduled');
});

test('replaces a failed registration still listed after its cleanup failed', async () => {
  const service = makeService();
  service.state.rejectSchedule = true;
  service.state.rejectCancellation = true;
  assert.equal((await service.reconcileReminders([task])).allSucceeded, false);
  assert.equal(service.pending.size, 1);

  service.state.rejectSchedule = false;
  service.state.rejectCancellation = false;
  const retry = await service.reconcileReminders([task]);
  assert.equal(retry.allSucceeded, true);
  assert.equal(retry.statuses.get(task.id).state, 'scheduled');
  assert.deepEqual(service.mutations().slice(-2), [['cancel', 'task-one'], ['schedule', 'task-one']]);
});

test('replaces a failed registration after a restart when cleanup also failed', async () => {
  const service = makeService();
  service.state.rejectSchedule = true;
  service.state.rejectCancellation = true;
  const failed = await service.reconcileReminders([task]);
  assert.equal(failed.statuses.get(task.id).state, 'unscheduled');
  assert.equal(service.pending.size, 1);

  service.state.rejectSchedule = false;
  service.state.rejectCancellation = false;
  service.calls.length = 0;
  const recovered = await service.restart().reconcileReminders([task]);
  assert.deepEqual(service.mutations(), [['cancel', 'task-one'], ['schedule', 'task-one']]);
  assert.equal(recovered.statuses.get(task.id).state, 'scheduled');
  assert.equal(recovered.allSucceeded, true);

  service.calls.length = 0;
  await service.restart().reconcileReminders([task]);
  assert.deepEqual(service.mutations(), []);
});

test('waits to schedule until the retry marker can be saved', async () => {
  const service = makeService();
  service.state.rejectRetryWrite = true;
  const failed = await service.reconcileReminders([task]);
  assert.equal(failed.statuses.get(task.id).state, 'unscheduled');
  assert.equal(failed.allSucceeded, false);
  assert.deepEqual(service.mutations(), []);

  service.state.rejectRetryWrite = false;
  const recovered = await service.restart().reconcileReminders([task]);
  assert.equal(recovered.statuses.get(task.id).state, 'scheduled');
  assert.deepEqual(service.mutations(), [['schedule', 'task-one']]);
});

test('does not overwrite a current alarm when the queue or permissions are temporarily unreadable', async () => {
  const service = makeService([queuedReminder()]);
  for (const failure of ['rejectList', 'rejectPermission']) {
    service.state[failure] = true;
    const result = await service.reconcileReminders([task]);
    assert.equal(result.allSucceeded, false);
    assert.deepEqual(result.statuses.get(task.id), { state: 'unscheduled' });
    service.state[failure] = false;
  }
  assert.deepEqual(service.mutations(), []);
  assert.equal(service.pending.size, 1);
});
