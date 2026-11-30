# Neil's SnapRemind progress

November 30, 2026 · Task storage, Android reminders, and QA

## What I implemented

- I kept SnapRemind's existing local storage and made saves run in order. The app preserves existing task IDs, image references, reminder choices, subjects, and theme settings.
- I made task saving work even when Android denies notification permission. The app reports whether a reminder was scheduled, unavailable, or could not be confirmed.
- I added a check that compares saved tasks with pending reminders when the app opens or returns to the foreground. Editing replaces the old reminder, and completing or deleting the task cancels it.

## What I verified

- `node --test` passed all 21 tests, including storage, reminder handling, and the existing OCR parser tests.
- Seven simulated app checks passed, including save after denial with **None** selected, reminder replacement and cancellation, and task recovery after reopening.
- I moved the Android build to a D: workspace after Windows blocked Gradle under Documents. I installed the additional Build-Tools 35.0.0 required by a native dependency and completed the release build.
- I verified the signed SnapRemind 0.1.0 APK, version code 1, and confirmed it contains the JavaScript bundle for launch without Metro.

## What remains

- Test storage and reminder behavior on a physical phone. Verify the APK launches on a second phone with Metro stopped and share the build with JD and Kim.
- Record the final device test results in Trello. The [Android QA guide](ANDROID-QA.md) lists the build and device checks.
