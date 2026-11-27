# SnapRemind

SnapRemind turns an announcement photo or screenshot into a task you can review, organize by subject, and schedule on your phone. Tasks and original images are stored on the device.

## Run on Android

This project uses Expo SDK 54 and React Native. Install Node.js, JDK 17, and Android Studio with the Android SDK. Start an emulator or connect an Android phone with USB debugging enabled.

```powershell
npm ci
npx expo run:android
```

Use a native build for on-device OCR. On Android, Google Play Services may need an internet connection to download the text recognition model on first use. For local setup, see the [Expo Android build guide](https://docs.expo.dev/guides/local-app-development/).

## Demo flow

1. Create a subject such as Mobile App Development.
2. Under Today, tap **Scan image** and import a screenshot of an announcement with an explicit future date and time. Tap **Extract text**.
3. Verify the suggested title, date, and time. Pick a reminder whose trigger is in the future and allow notifications when prompted.
4. Save, open the original announcement from the task details, then find the task on its due date under **Upcoming**.
5. Add an undated personal task under **General**. Find it under **Tasks**, then restart the app and confirm both tasks are still there.
6. On Android, test a reminder a few minutes in the future with the app in the background. Edit the due time or mark the task complete to check that the previous reminder is canceled.

OCR drafts support English month names and ISO dates with an explicit year. Ambiguous or missing details can be entered manually. Android may deliver reminders inexactly based on device settings and battery management.
