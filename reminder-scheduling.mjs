import { formatDue, reminderDate, validateTask } from './planner.mjs';

const channelId = 'deadlines';
const taskPrefix = 'task-';

function getReminderTime(task) {
  if (typeof task.title !== 'string' || typeof task.date !== 'string' || typeof task.time !== 'string' ||
      !task.date || !task.time || !Number.isInteger(task.reminder) || task.reminder < 0 || validateTask(task)) {
    return NaN;
  }
  return reminderDate(task).getTime();
}

function matchesReminder(queued, reminder) {
  const trigger = queued?.trigger;
  const content = queued?.content;
  if (content?.title !== reminder.title || content?.body !== reminder.body || trigger?.repeats ||
      (trigger?.channelId != null && trigger.channelId !== channelId)) {
    return false;
  }

  // Expo Android serializes a native date trigger as "value" in milliseconds.
  if (trigger?.type === 'date') {
    const date = trigger.value ?? trigger.date;
    if (date != null) return (date instanceof Date ? date.getTime() : date) === reminder.time;
  }
  return content.data?.snapRemindReminderAt === reminder.time;
}

export function createReminderService(notifications, platform, now = Date.now) {
  const retryIdentifiers = new Set();

  async function readReminderPermission({ request = false } = {}) {
    if (platform === 'web') return false;
    if (platform === 'android') {
      let channel = await notifications.getNotificationChannelAsync(channelId);
      if (!channel) {
        channel = await notifications.setNotificationChannelAsync(channelId, {
          name: 'Task reminders',
          importance: notifications.AndroidImportance.DEFAULT,
        });
      }
      if (channel && channel.importance === notifications.AndroidImportance.NONE) return false;
    }

    function isAllowed(status) {
      return status.granted ||
        (platform === 'ios' && status.ios?.status === notifications.IosAuthorizationStatus.PROVISIONAL);
    }

    const status = await notifications.getPermissionsAsync();
    if (isAllowed(status)) return true;
    return request && status.canAskAgain === true && isAllowed(await notifications.requestPermissionsAsync());
  }

  async function reconcileReminders(tasks) {
    const statuses = new Map();
    const desired = new Map();
    const currentTime = now();
    for (const task of tasks) {
      if (typeof task?.id !== 'string' || !task.id || task.completed || task.reminder == null) continue;
      const time = getReminderTime(task);
      if (!Number.isFinite(time)) {
        statuses.set(task.id, { state: 'unscheduled' });
        continue;
      }
      if (time <= currentTime) statuses.set(task.id, { state: 'expired' });
      desired.set(taskPrefix + task.id, {
        id: task.id, time, title: task.title, body: 'Due ' + formatDue(task),
      });
    }

    let allowed;
    let allSucceeded = true;
    if (desired.size) {
      try {
        allowed = await readReminderPermission();
      } catch {
        allSucceeded = false;
      }
      for (const { id, time } of desired.values()) {
        if (time > currentTime) statuses.set(id, { state: allowed === false ? 'unavailable' : 'unscheduled' });
      }
    }
    if (platform === 'web') return { statuses, allSucceeded };

    const queued = new Map();
    try {
      for (const notification of await notifications.getAllScheduledNotificationsAsync()) {
        const identifier = notification?.identifier;
        if (typeof identifier === 'string' && identifier.startsWith(taskPrefix)) {
          queued.set(identifier, queued.has(identifier) ? null : notification);
        }
      }
    } catch {
      return { statuses, allSucceeded: false };
    }

    const matching = new Set();
    const failedCancellations = new Set();
    async function cancel(identifier) {
      try {
        await notifications.cancelScheduledNotificationAsync(identifier);
        retryIdentifiers.delete(identifier);
      } catch {
        failedCancellations.add(identifier);
        retryIdentifiers.add(identifier);
        allSucceeded = false;
      }
    }

    for (const identifier of retryIdentifiers) {
      if (!queued.has(identifier)) retryIdentifiers.delete(identifier);
    }
    for (const [identifier, notification] of queued) {
      const reminder = desired.get(identifier);
      if (allowed !== false && reminder && !retryIdentifiers.has(identifier) && matchesReminder(notification, reminder)) {
        matching.add(identifier);
      } else {
        await cancel(identifier);
      }
    }

    if (allowed) {
      for (const [identifier, { id, time, title, body }] of desired) {
        if (failedCancellations.has(identifier)) continue;
        if (time <= now()) {
          // Android may still deliver an unchanged inexact alarm after the requested time.
          statuses.set(id, { state: 'expired' });
          continue;
        }
        try {
          if (!matching.has(identifier)) {
            await notifications.scheduleNotificationAsync({
              identifier,
              content: { title, body, data: { snapRemindReminderAt: time } },
              trigger: { type: notifications.SchedulableTriggerInputTypes.DATE, date: new Date(time), channelId },
            });
          }
          statuses.set(id, time > now() ? { state: 'scheduled', time } : { state: 'expired' });
        } catch {
          // Expo can save the request before Android rejects the alarm.
          allSucceeded = false;
          await cancel(identifier);
        }
      }
    }

    return { statuses, allSucceeded };
  }

  return { readReminderPermission, reconcileReminders };
}
