# Deploying TILA AI

Frontend (React/Vite) on **Vercel**, backend (Express) on **Render**, database on **MongoDB Atlas**,
code execution on **onlinecompiler.io**, AI on **Google Gemini**. Other hosts work the same way:
the backend is a plain `node server.js` in `server/`, the frontend is the static `dist/` folder.

## 0. Before you start

- **Use new keys.** Any key that was ever in `.env.local`, a chat or a screenshot should be rotated
  (Gemini, ElevenLabs, onlinecompiler.io). Keys go only into the host's environment settings.
- **Make `tiva-ai` its own git repository.** `C:\Users\<you>\Desktop` is itself a git repo, so run
  `git init` *inside* `tiva-ai` first, or commits will land in the Desktop repo.
- Check nothing secret is staged: `git status` must not list `.env`, `.env.local` or `server/.env`
  (they are in `.gitignore`).

```powershell
cd "C:\Users\<you>\Desktop\tiva-ai"
git init
git add .
git status            # confirm: no .env / .env.local / server/.env, no node_modules, no dist
git commit -m "TILA AI"
git branch -M main
git remote add origin https://github.com/<you>/tila-ai.git
git push -u origin main
```

## 1. MongoDB Atlas

1. Create a cluster. M0 (free) is fine for a trial; use **M10+** for real colleges (backups, no
   shared throughput) and **M30** for large exam windows.
2. Database Access: a user with read/write on the TILA database only.
3. Network Access: Render has no fixed outbound IP on most plans, so allow `0.0.0.0/0` and use a
   long random database password.
4. Copy the connection string (`mongodb+srv://...`) for `MONGODB_URI`.

## 2. Backend on Render

**Option A, Blueprint (uses `render.yaml`):** Dashboard > New > Blueprint > select the repo. Fill in
the values it asks for. `JWT_SECRET` is generated for you.

**Option B, manual:** New > Web Service > the repo, then:

| Setting | Value |
|---|---|
| Root directory | `server` |
| Build command | `npm ci` |
| Start command | `node server.js` |
| Health check path | `/api/health` |
| Instance | paid (Starter or above). Free instances sleep, which stops the assessment timer |

Environment variables (full list with comments in `server/.env.example`):

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `MONGODB_URI` | from step 1 |
| `JWT_SECRET` | 64+ random characters: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `CORS_ORIGIN` | your frontend URL(s), comma-separated, no trailing slash. Required: the server won't start without it in production |
| `FRONTEND_URL` | same frontend URL |
| `ONLINECOMPILER_API_KEY` | from api.onlinecompiler.io |
| `GEMINI_API_KEY` | from Google AI Studio |
| `GEMINI_MODEL`, `GEMINI_MODEL_*`, `GEMINI_FALLBACK_MODELS` | as in `server/.env.example` |
| `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`, `SUPER_ADMIN_NAME` | your owner account |

After the first deploy, open the service's **Shell** and run once:

```bash
npm run seed:production     # loads the global question bank + creates the super admin
```

(`seed:demo` is refused when `NODE_ENV=production`, so no demo accounts with known passwords.)

Check `https://<your-backend>.onrender.com/api/health` returns
`{"status":"ok","execution":"onlinecompiler",...}`.

## 3. Frontend on Vercel

1. Add New > Project > import the repo. Root directory: the repo root. `vercel.json` already sets
   Vite, `npm ci`, `npm run build`, `dist`, page routing, caching and security headers.
2. Environment variable: `VITE_API_URL = https://<your-backend>.onrender.com/api`
   (plus `VITE_ELEVENLABS_AGENT_ID` if you use voice). Nothing else; `VITE_*` values are public.
3. Deploy, then put the Vercel URL in the backend's `CORS_ORIGIN` and `FRONTEND_URL` and redeploy
   the backend.

## 4. Custom domains (optional)

Add `app.yourdomain.com` in Vercel and `api.yourdomain.com` in Render (both issue HTTPS). Then update
`VITE_API_URL` (redeploy frontend) and `CORS_ORIGIN` / `FRONTEND_URL` (redeploy backend).

## 5. Smoke test on the live site

1. Log in as the super admin and change the password.
2. Create a college, a college admin and a lecturer; invite a student and register with the link.
3. Lecturer: bulk-import a Word file with images, approve and publish it.
4. Student: Run and Submit a practice question (results say "Accepted", no "predicted by AI" banner),
   then take a short proctored test.
5. Lecturer: download the leaderboard Excel file.
6. Open `https://<frontend>/App.tsx`: you should get the app or a 404, never source code.

## 6. Keep it running

- Uptime monitor (e.g. UptimeRobot) on `/api/health`.
- Atlas: backups on, alerts for CPU / connections / disk; restore a backup once to be sure it works.
- Render logs after each exam (slow requests are logged with a 🐢).
- onlinecompiler.io dashboard: monthly runs used. **Each test case counts as one run.**

## Capacity notes

- One backend instance is the supported setup. Rate limits and the server cache are in memory per
  instance; before running 2+ instances, move them to a shared store (Redis).
- Rate limits count per signed-in user, so a whole campus behind one IP is not locked out.
  Failed logins are limited per account (10 / 15 min) and per IP (300 / 15 min, `AUTH_FAILURES_PER_IP`).
- onlinecompiler.io free plan: 100,000 runs/month, 60/minute, 4 at once, which is about six
  10-test submissions per minute for the whole platform. Large exams need a bigger plan (or a
  self-hosted Judge0 via `JUDGE0_URL`).
- Gemini free tier has low per-minute limits; the app falls back across models automatically, but use
  a paid key for real classes.
