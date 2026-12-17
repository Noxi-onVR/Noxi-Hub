# Noxi hub — public version

The full Noxi hub: accounts + guest mode, one global chat, profile
pictures, display-name / username changing, feedback & star reviews with
the scrolling reviews strip, DuckDuckGo search, the big clock, Santa,
meteor / shooting stars, the ASMR logo tap, the Spotify panel, and all
~31 mini-games including Crime Crine. The Founder (Noxi) gets the crown
badge and the Founder Editor to rename / re-icon the site for everyone.

Plain Node.js, no dependencies to install. `npm start` runs everything.

## What's in here

- `server.js` — the whole server (accounts, chat, reviews, online count)
- `package.json` — tells the host how to start it (`npm start`)
- `public/index.html` — the whole hub (one file, all the games inside)
- `README.md` — this file

Accounts, chat messages, reviews and site settings are saved by the
server into a `data.json` file it creates next to `server.js`. You do
**not** upload `data.json` — it appears on its own when the site runs.

## Put it on the internet (GitHub → Render, both free)

### 1. Upload to GitHub

1. Open your empty GitHub repo (for example `Noxi-Hub`).
2. Click **uploading an existing file** (or **Add file → Upload files**).
3. Drag in the **contents** of this folder — these 4 things, not the
   folder itself:
   - `server.js`
   - `package.json`
   - `README.md`
   - the `public` folder (it contains just `index.html`)
4. Click **Commit changes**.

### 2. Deploy on Render

1. Go to [render.com](https://render.com) and sign in with GitHub.
2. **New + → Web Service**, and pick your `Noxi-Hub` repo.
3. Settings:
   - **Language / Runtime:** Node
   - **Build Command:** leave it **empty** (delete anything in there)
   - **Start Command:** `npm start`
   - **Instance Type:** **Free**
4. Click **Create Web Service** and wait for the first deploy to finish.
   Render gives you a public address like `https://noxi-hub.onrender.com`.

### 3. Claim your Founder crown FIRST

⚠️ The **first** person to create an account named **Noxi** on the fresh
site becomes the Founder (crown + Founder Editor). So as soon as the
site is live, **before sharing the link with anyone**, open it and sign
up with username `Noxi` and a password only you know.

### 4. Get found on Google

1. Go to [Google Search Console](https://search.google.com/search-console)
   and add your Render address as a property (URL prefix).
2. Verify ownership using the HTML-tag method if asked, then use
   **URL Inspection → Request Indexing** on your homepage.
3. Indexing can take a few days. Sharing the link around helps too.

## Good to know (free tier honesty)

- **Sleep:** Render's free tier puts the site to sleep after ~15 minutes
  with no visitors. The next visitor waits ~30–60 seconds while it wakes
  up, then it's fast again.
- **Data resets:** accounts, chat, reviews and site settings live in
  `data.json` on the server's disk, and free-tier disks are wiped when
  the service restarts or redeploys. That means accounts/chat/reviews
  can reset to empty. If that happens, sign up as `Noxi` again first to
  re-claim the Founder crown before sharing the link. (Keeping data
  forever needs a paid persistent disk or a hosted database later —
  the site itself doesn't need to change much for that.)

## Run it on your own computer (optional)

With [Node.js](https://nodejs.org) installed:

```
npm start
```

Then open http://localhost:3000
