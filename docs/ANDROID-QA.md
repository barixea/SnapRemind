# SnapRemind Android build and QA

SnapRemind 0.1.0 uses Android application ID `com.snapremind.app` and version code 1. The QA build uses the release variant so the app can launch with its bundled JavaScript. The Expo SDK 54 template uses a test signing key for this local build. Share the resulting APK with JD and Kim. Use the same QA signer for future updates that need to retain installed test data.

## Build on Windows

Use Node.js 20.19.4 or newer and JDK 17. In Android Studio's SDK Manager, install Android SDK Platform 36, Build-Tools 36.0.0 and 35.0.0, Platform-Tools, NDK 27.1.12297006, and CMake 3.30.5. Point `ANDROID_HOME` and `JAVA_HOME` to those installations for the build. One native dependency requires Build-Tools 35.0.0. If Gradle selects an older CMake, add `cmake.dir` in the generated `android/local.properties` and point it to the installed CMake 3.30.5 folder. [Expo Android setup](https://docs.expo.dev/guides/local-app-development/) · [Android NDK and CMake setup](https://developer.android.com/studio/projects/install-ndk)

Run these commands from the project root.

```powershell
npm.cmd ci
node --test
npx.cmd expo prebuild --platform android --no-install

Push-Location .\android
try {
  .\gradlew.bat :app:assembleRelease
  if ($LASTEXITCODE -ne 0) { throw "The Android build failed." }
} finally {
  Pop-Location
}

$apk = '.\android\app\build\outputs\apk\release\app-release.apk'
& "$env:ANDROID_HOME\build-tools\36.0.0\apksigner.bat" verify --print-certs $apk
if ($LASTEXITCODE -ne 0) { throw "The APK signature check failed." }
Copy-Item -LiteralPath $apk -Destination '.\SnapRemind-0.1.0-qa-release.apk'
```

If Gradle cannot find Java or the SDK, confirm `java -version`, `JAVA_HOME`, `ANDROID_HOME`, and the packages in SDK Manager. If a phone already has `com.snapremind.app` signed with a different key, use a fresh test phone or coordinate with the original builder. Clearing or removing the existing install deletes its local tasks.

## Install and test

On each test phone, open the APK delivered by the group and approve installation from the trusted file app when prompted. With USB debugging enabled, installation from a PC is also possible with `adb install -r .\SnapRemind-0.1.0-qa-release.apk`. Launch the app with Metro stopped. Record the phone model, Android version, APK version, and actual result for each check.

| Check | Steps and expected result |
| --- | --- |
| Native launch | Open the release APK with the USB cable disconnected and Metro stopped. Today, Upcoming, Tasks, and Subjects open. Repeat on a second physical phone. |
| Persistence | Create one manual task and one scanned task. Add a custom subject, switch themes, and mark one task complete. Close and relaunch. Check titles, notes, dates, times, reminder preferences, completion, theme, subjects including General, and the scanned task's original image. Repeat after **Settings → Apps → SnapRemind → Force stop** and reopening. |
| Background reminder | With permission granted, set **At deadline** on a task due a few minutes ahead. Press Home and record when the notification arrives. Android can delay inexact alarms. Keep the test separate from Force stop and record the actual delay. |
| Reschedule | Change the due time of a task with an **At deadline** reminder. Confirm the details show the replacement time. Watch the original and replacement windows for a stale or duplicate notification. |
| Complete and delete | Schedule two future reminders. Complete one task and delete the other before their deadlines. Confirm neither posts. Reopen the completed task while its reminder is still in the future to check that it can schedule again. |
| Deny or revoke | Deny the notification prompt or revoke SnapRemind's permission in Android settings. Select **None**, save, and reopen the edit screen to confirm **None** is still selected. Separately, save a future reminder with permission denied. The task saves and the reminder shows as unavailable. Grant permission and return to the app to check that the future reminder is restored. Repeat with only the **Task reminders** channel disabled. |
| Past time and reboot | Save a task with a past reminder. Its details say the time passed. For a separate future reminder, reboot without placing the app in Force stop, unlock the phone, and observe delivery. Check that saved tasks are still available. |

Android controls when inexact alarms are delivered. On Android 15 and later, **Force stop** cancels an app's pending intents until it leaves the stopped state. Test normal background delivery separately from the storage test above. [Inexact alarms](https://developer.android.com/develop/background-work/services/alarms#inexact) · [Android 15 stopped state](https://developer.android.com/about/versions/15/behavior-changes-all#stopped-state)

## Verification status

- **Passed locally.** All 21 tests passed with `node --test`. Seven simulated app checks also passed, including saving with **None** after permission denial, reminder replacement and cancellation, and reopening saved tasks.
- **Release APK verified.** Gradle built the signed SnapRemind 0.1.0 QA APK, version code 1. Android Build Tools verified its signature and application ID `com.snapremind.app`. The APK contains the JavaScript bundle.
- **Awaiting physical-device verification.** ADB listed no connected phones. The native launch, storage, reminder, and other phone checks listed above are pending.

## Implementation for the presentation

Manual and scanned tasks use the same save path. Saves run in order and keep the existing AsyncStorage key, task IDs, and image references. The reminder choice is part of the saved task. Expo registers the actual Android notification under that task's identifier. Saving still succeeds if Android denies permission or registration fails, and the app shows the resulting status. Launching or returning to the app compares saved tasks with the pending reminder list so it can retry missing registrations and clean up obsolete ones.
