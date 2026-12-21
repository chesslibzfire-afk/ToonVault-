# ToonVault

ToonVault is a personal vault for cartoon and movie scenes. Save clips and
screenshots, tag moods, add season and episode numbers, track show progress,
and share recap cards. It runs as a website and as an Android app.

## What it does

- **Vault**: save video clips and screenshots of scenes. Add shows by TMDb
  search or by typing a custom name. Sort them into show folders. Tag each
  scene with a mood (built in or your own), season and episode, and notes.
  Filter by mood or genre, view a timeline, and open the Wrapped recap to
  share a card or story video.
- **Tracker**: follow show progress, tick off episodes, and jump back to the
  show you are watching now.
- **Profile**: see stats, pick a theme, set your TMDb API key, manage stored
  clips, make a backup or restore from one, and sign in (optional).

## Tech stack

- React 18 and Vite 5
- Capacitor 8 (wraps the app for Android)
- IndexedDB for saved data, with a localStorage fallback. Old localStorage
  data is moved across once, automatically.
- Optional Supabase account (email sign in)
- TMDb API for show search and posters
- `lucide-react` icons and `mp4-muxer` for story video export

## How app versions work

`index.html` loads `src/launch.jsx`. That file finds the newest
`src/AppV<number>.jsx` file (currently `src/AppV7.jsx`) and starts it.
To ship a new version, add `src/AppV8.jsx` (or the next number). Nothing
else needs to change. If the app crashes, `launch.jsx` shows the error on
screen instead of a blank page.

## Project layout

```
index.html                  page shell, loads src/launch.jsx
src/launch.jsx              starts the newest AppV*.jsx, shows errors on screen
src/AppV7.jsx               main app: Vault, Tracker and Profile tabs
src/SceneVaultV7.jsx        scene vault: folders, scenes, moods, viewer, Wrapped
src/Tracker.jsx             show progress and episode checklist
src/storage.js              IndexedDB store (with localStorage fallback)
src/videoStore.js           keeps clip video files on the device
src/zipStore.js             backup and restore in ZIP format
src/shareTools2.js          share files and images
src/supabase.js             optional account service (configured at runtime)
src/tmdb.js                 TMDb API wrapper
src/themes.jsx, brand.js    themes and shared branding
src/app-icon.png            source image for the Android app icon
src/autoCrop.js, cardLayout.js, videoLength.js, tvData.js, vaultData.js,
  backNav.js, shareTools2.js, storyVideo2.js   supporting modules
.env.example                optional environment values for local runs
capacitor.config.json       Capacitor settings (app ID is set by the build)
.github/workflows/          deploy.yml (website) and build-android-fixed.yml (APK)
signing/                    debug signing key and its fingerprint (used by the APK build)
```

## Run it locally

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev
```

Open the local address it prints (usually `http://localhost:5173`).

Other scripts:

```bash
npm run build     # build the website into dist/
npm run preview   # serve the built website locally
```

Data is saved in the browser on your device (IndexedDB). No account or
server is needed to use the app.

## Keys and optional setup

- **TMDb key**: paste your own API key in the app, in the Add Show sheet or
  under Profile. The Android build also reads an optional `VITE_TMDB_KEY`
  secret from GitHub Actions.
- **Supabase (optional)**: create a free project at
  [supabase.com](https://supabase.com), then paste the project URL and the
  anon public key in the app's account screen. You can also copy
  `.env.example` to `.env` and fill in `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_ANON_KEY` for local runs. Never commit the `.env` file.

## Website (GitHub Pages)

Every push to `main` runs `.github/workflows/deploy.yml`. It builds the app
and publishes `dist/` to GitHub Pages. To turn it on, go to
**Settings -> Pages** and set **Source** to **GitHub Actions**. The site is
published at `https://<username>.github.io/<repo>/`.

## Android APK

Every push to `main` (or a manual run) runs
`.github/workflows/build-android-fixed.yml`. It does these steps:

1. Builds the web app.
2. Sets the app ID to `com.chesango.toonvault` and the app name to `ToonVault`.
3. Adds ToonVault to the Android Share menu for photos and videos.
4. Generates the Android project fresh with `npx cap add android`. The
   `android/` folder is not committed (it is in `.gitignore`).
5. Makes the launcher icons from `src/app-icon.png`.
6. Signs the APK with the debug key saved in `signing/debug.keystore`.
7. Builds a debug APK and names it `toonvault.apk`.
8. Publishes it to a Release with the tag `toonvault`, titled
   `ToonVault build <run number>`. Each new build replaces the previous APK.

**Install it on your phone:**

1. Open the **Actions** tab and wait for the build to show a green tick.
2. Open **Releases** and pick the newest `ToonVault build` (tag `toonvault`).
3. Download `toonvault.apk` on your phone.
4. Open the file to install. Android asks for permission to install from
   unknown sources the first time. This is normal for an app that is not
   from the Play Store.

This is a debug build, not a Play Store release. Because the app ID and
signing key stay the same, new builds install over the old app. Keep
`signing/debug.keystore` safe: if it changes, Android will refuse to update
and you must uninstall the old app once. Do not use this key for a public
release.

## Data and backups

Scenes, shows, moods, and settings stay on your device. Use **Backup &
Restore** in Profile to export a ZIP file and to import it on another
device or after a reinstall. To save space, you can remove the app's copy of
clip videos; your original files stay in your gallery, and Restore Clips
matches them back by file name.

## Credits

This product uses the TMDB API but is not endorsed or certified by TMDB.
