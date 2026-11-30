# SnapRemind progress

## November 28, 2026 · Image capture and OCR

- **Implemented.** Restore image-picker results when Android recreates the activity. Keep import and manual review available after camera denial or OCR failure.
- **Verified.** All six OCR parser tests passed. A deadline without a time stays blank even when nearby text contains office hours. Conflicting deadlines stay available for manual review.
- **Fixed the native build.** Pinned the font package to the version that matches Expo SDK 54. Built and launched a debug APK on the Google Play Android emulator.
- **Fixed first-run OCR.** The original build could fail while Google Play Services fetched the recognition model. The rebuilt debug APK contains the Latin-script model and successfully extracted text in airplane mode.
- **Verified on the Android emulator.** Denying camera permission leaves image import and manual review available. A photo from the virtual camera returned to SnapRemind and appeared in the capture preview.
- **Verified offline OCR review.** The clear fixture produced `Submit UI wireframes`, `2026-12-12`, and `23:59` from an 11:59 PM deadline. A second fixture with office hours on a separate line left the task time blank and accepted a manual time of `17:00`.
- **Verified saved attachments.** Saved the clear fixture under Mobile App Development, stopped and restarted the app, and reopened the original announcement from the task.
- **Verified recovery and manual review.** With Android's **Don't keep activities** setting enabled, returning from the picker restored the preview. Both a blank image and a deliberately blurred image showed a no-text message and opened the editable review form. Restored the Android setting after the test.
- **Recorded the demo.** [SnapRemind OCR demo](docs/SnapRemind-OCR-Demo.mp4) shows choosing a screenshot, extracting the deadline, saving the reviewed task, and opening the original image.
- **Remaining checks.** Repeat the capture and review flow on a physical Android phone with Kim's announcement images. The emulator checks used temporary fixtures.

## November 30, 2026 · Reminder restart fix

- Based the fix on Neil's storage and reminders branch at `7dccab8`.
- SnapRemind now records reminder registration attempts in local storage before handing them to Android or iOS. If registration or cleanup fails, the app retries the uncertain request after restart before reporting it as scheduled.
- The restart regression test failed on Neil's original code and passed with the fix. All 23 automated tests passed, including a check that scheduling waits until the retry record can be saved.
- Expo exported the Android JavaScript bundle successfully.
- Louie confirmed SnapRemind launches on the Android Studio emulator from the combined fix branch.
- Physical Android checks are still pending, including background delivery and cancellation.
