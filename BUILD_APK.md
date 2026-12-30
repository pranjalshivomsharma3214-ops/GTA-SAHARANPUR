# Saharanpur VI — Real Android APK Build Guide

This container does not include Java/Gradle/Android SDK, so a real compiled `.apk` binary is generated automatically via GitHub Actions cloud build (free, no Android Studio required).

## Steps to download your real `app-debug.apk`:

1. Click **GitHub** in AI Studio and push/sync this project to a repository.
2. Open your repository on GitHub → go to the **Actions** tab.
3. Click **Build Saharanpur VI Android APK** (it starts automatically on push to `main`, or click **Run workflow**).
4. Once green (~3–5 minutes), scroll down to **Artifacts** and download **`Saharanpur-VI-APK`** — inside is the real standalone offline Android `.apk` (`com.saharanpurvi.game`) with the Ghanta Ghar icon and fullscreen landscape mode.
5. Install the `.apk` on your Android phone (allow "Install unknown apps" if prompted).

## Local build (optional, if you have Android Studio installed)

```bash
npm install
npm run build
npm install --no-save @capacitor/core @capacitor/cli @capacitor/android
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
```
Output APK: `android/app/build/outputs/apk/debug/app-debug.apk`
