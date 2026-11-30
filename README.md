# SnapRemind

SnapRemind turns an announcement photo or screenshot into a task you can review, organize by subject, and schedule on your phone. Tasks and original images are stored on the device.

## Run on Android

This project uses Expo SDK 54 and React Native. Install Node.js, JDK 17, and Android Studio with the Android SDK. Start an emulator or connect an Android phone with USB debugging enabled.

```powershell
npm ci
npx expo run:android
```

Use a native build for on-device OCR. The Android build includes the Latin-script text recognition model, so a fresh install can scan without downloading a model. For local setup, see the [Expo Android build guide](https://docs.expo.dev/guides/local-app-development/).

If you generated the Android project before the OCR model was bundled, run `npx expo prebuild --platform android` before rebuilding.

For a standalone APK and group testing, follow the [Android build and QA guide](docs/ANDROID-QA.md). From the project root, run `node --test` for the parser, storage, and reminder tests.

## Test image capture

Run `node --test planner.test.mjs` to check the draft parser. On Android, test these cases with a native build:

| Case | Expected result |
| --- | --- |
| Import a screenshot and take a photo of a clear announcement | Both show a preview. An explicit deadline such as `Due: December 8, 2026 at 11:59 PM` fills the date and sets the time to `23:59`. Use a future date if testing a reminder. |
| Import an announcement with a date and unrelated office hours on a separate line | The date is suggested and the time stays blank. Enter the time in **Review task** if needed. |
| Try a blank image or deny camera access | A blank image can go to manual review. Denying camera access still allows image import. |
| Temporarily enable **Don't keep activities** in Android Developer options and return from the image picker | The selected preview is restored. Turn the setting off after this check. |
| Confirm the draft, save it, and restart the app | **Open original announcement** still opens the selected image from the saved task. |

## Demo flow

1. Create a subject such as Mobile App Development.
2. Under Today, tap **Scan image** and import a screenshot of an announcement with an explicit future date and time. Tap **Extract text**.
3. Verify the suggested title, date, and time. Pick a reminder whose trigger is in the future and allow notifications when prompted.
4. Save, open the original announcement from the task details, then find the task on its due date under **Upcoming**.
5. Add an undated personal task under **General**. Find it under **Tasks**, then restart the app and confirm both tasks are still there.
6. On Android, test a reminder a few minutes in the future with the app in the background. Edit the due time or mark the task complete to check that the previous reminder is canceled.

OCR drafts support English month names and ISO dates with an explicit year. Ambiguous or missing details can be entered manually. Android may deliver reminders inexactly based on device settings and battery management.
