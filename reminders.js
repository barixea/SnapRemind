import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { createReminderService } from './reminder-scheduling.mjs';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false,
  }),
});

export const { readReminderPermission, reconcileReminders } = createReminderService(Notifications, Platform.OS, AsyncStorage);
