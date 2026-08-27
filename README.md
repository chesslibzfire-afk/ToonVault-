# Cartoon-Verse Daily — real build

This is the real, standalone version of the app we prototyped in Claude —
same design, same 20+ Playground tools, same Mood Hub, ported to an actual
website project. Unlike the Claude artifact, this one can make real network
requests, so live TMDb data genuinely works here.

## What's done vs. what's next

**Done and tested:**
- Real Vite + React project — builds clean (`npm run build` succeeds)
- The full app, ported over from the Claude prototype, confirmed working
  against real browser `localStorage` (not a mock)
- A TMDb service module (`src/tmdb.js`), ready to use
- A Supabase auth module (`src/supabase.js`), ready to use — but with
  no login screen wired into the UI yet, and it needs real credentials
  from you first

**Not done yet (the next phase):**
- An actual login screen using `src/supabase.js`
- Swapping the Feed/Mood Hub's hand-written content for live TMDb calls
- Deploying it somewhere with a real URL (GitHub Pages, etc.)
- Wrapping it as an Android APK with Capacitor

## Running it yourself

You'll need [Node.js](https://nodejs.org) installed on a computer (this
won't run from your phone alone).

```bash
npm install
npm run dev
```

Then open the local address it prints (usually `http://localhost:5173`).
Everything should work exactly like the Claude preview did, except now the
**Live Data (Experimental)** tool in Playground should actually succeed
when you test it with your TMDb key — that's the whole point of this move.

## Setting up your account (optional, for later)

The app runs fine with zero setup — it just uses local browser storage,
same as the prototype. If/when you want a real synced account:

1. Create a free project at [supabase.com](https://supabase.com)
2. Copy `.env.example` to `.env`
3. Paste in your project's URL and anon/public key (Settings → API)
4. Restart `npm run dev`

The app doesn't use any of this yet — that login screen is the next thing
to build, once you've got a project set up.

## Building the Android APK

This repo now includes everything needed for a real, installable Android
app — a Capacitor-wrapped native project (`android/`) plus a GitHub Actions
workflow (`.github/workflows/build-android.yml`) that builds the actual
`.apk` file in the cloud, since building Android apps needs the full
Android SDK, which realistically only exists on GitHub's servers or a
proper dev machine — not a phone.

**How it works:** every push to `main` automatically:
1. Builds the web app
2. Builds a real Android `.apk` (a debug build — not signed for the Play
   Store, just installable directly on your own device)
3. Publishes it to a **"latest" Release** on the repo, replacing the
   previous one each time

**Getting the app onto your phone:**
1. Push this project to GitHub (same as the website steps above)
2. Wait for the **Actions** tab to show a green checkmark (~5-10 minutes
   the first time, since it's setting up the Android SDK from scratch)
3. Go to the repo's **Releases** page (right sidebar, or `github.com/YOUR_USERNAME/YOUR_REPO/releases`)
4. Download `cartoon-verse-daily.apk` from the "latest" release, directly
   in your phone's browser
5. Open the downloaded file to install — Android will ask permission to
   "install from unknown sources" the first time, since this isn't from
   the Play Store. That's expected, not a red flag, for this kind of
   personal install.



One honest note first: **GitHub Pages on the free plan requires a public repo.**
Private repos need a paid GitHub Pro plan to use Pages, and even then the
*deployed site* is still publicly viewable by anyone with the link — repo
privacy only hides the source code, not the live app. For this first test
(proving TMDb works outside the Claude sandbox), a public repo is fine —
it'll sit at an obscure link nobody stumbles onto. For a genuinely private
long-term app, the Capacitor/APK path is the better fit instead.

This repo already includes a GitHub Actions workflow
(`.github/workflows/deploy.yml`) that auto-builds and deploys on every push
— you shouldn't need to touch it.

**Steps:**
1. Create a new **public** repo on GitHub (any name, e.g. `cartoon-verse-daily`)
2. Push this project to it:
   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
   git push -u origin main
   ```
3. On GitHub: **Settings → Pages → Build and deployment → Source** → set to
   **GitHub Actions**
4. Push (or re-push) — the Actions tab will show the workflow running
5. Once it finishes (~1 minute), your live URL is:
   `https://YOUR_USERNAME.github.io/YOUR_REPO/`

From there: open the site, go to Playground → Live Data (Experimental),
paste your TMDb key, and test the connection for real.

