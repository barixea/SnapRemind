import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { formatDue, reminderDate } from './planner.mjs';

const channelId = 'deadlines';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false,
  }),
});

export async function canScheduleReminders() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(channelId, {
      name: 'Task reminders', importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  const allowed = (status) => status.granted ||
    status.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
  return allowed(await Notifications.getPermissionsAsync()) ||
    allowed(await Notifications.requestPermissionsAsync());
}

export async function syncReminder(task) {
  const identifier = 'task-' + task.id;
  await Notifications.cancelScheduledNotificationAsync(identifier);
  const date = reminderDate(task);
  if (task.completed || !date || date.getTime() <= Date.now()) return;
  await Notifications.scheduleNotificationAsync({
    identifier,
    content: { title: task.title, body: 'Due ' + formatDue(task) },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId },
  });
}
