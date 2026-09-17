# Deploying to Render

This app is a Next.js server app with a PostgreSQL database. A [`render.yaml`](./render.yaml)
Blueprint provisions both a **free web service** and a **free managed PostgreSQL** in one step, and
seeds the full HSBC dataset on the first deploy.

## One-time deploy (Render Blueprint)

1. **Push this repo to GitHub** (already done if you're reading this there).
2. In **Render → New → Blueprint**, connect this repository. Render reads `render.yaml` and shows
   a web service (`edstellar-tna-tni-engine`) + a database (`tna-tni-db`).
3. Click **Apply**. Render will:
   - create the free Postgres and inject `DATABASE_URL`,
   - generate a `SESSION_SECRET`,
   - build the app, run `prisma migrate deploy`, and run `prisma/provision.ts`
     (which imports the HSBC org, framework, employees, ratings, focus groups, themes,
     programmes and a locked calendar — **only if the database is empty**, so redeploys never
     wipe data).
4. Add your **`ANTHROPIC_API_KEY`** in the service's **Environment** tab (it's marked `sync:false`,
   so it isn't stored in the repo). The app runs without it, but AI features (JD parsing,
   focus-group synthesis, TNA narrative, learning paths) are disabled until it's set.
5. Open the service URL and sign in — see the accounts below.

> Free tier notes: the web service spins down after ~15 min of inactivity (first request after
> that cold-starts in ~30–60s), and Render's free Postgres expires after 90 days (upgrade or
> recreate to keep it). File uploads/exports use ephemeral storage; the dataset lives in Postgres.

## Login accounts (seeded)

Password for all: **`Password123!`**

| Role | Email |
|---|---|
| Programme Admin | `admin@edstellar.local` |
| HR Head | `hr@edstellar.local` |
| Department Head | `depthead@edstellar.local` |
| Manager | `manager@edstellar.local` |
| Employee | `employee@edstellar.local` |
| Focus Group Facilitator | `facilitator@edstellar.local` |

## Local development (now on PostgreSQL)

```bash
docker compose up -d                 # local Postgres on :5432
cp .env.example .env.local           # set DATABASE_URL, SESSION_SECRET, ANTHROPIC_API_KEY
cp .env.local .env                   # Prisma CLI reads .env
npx prisma migrate deploy            # or: npm run db:migrate
npm run db:provision                 # seed users + HSBC data (idempotent)
npm run dev
```

No Docker? Point `DATABASE_URL` at any Postgres you have (create a database first), then run the
same `migrate` + `db:provision` steps.

## Re-seeding / refreshing data

- `npm run db:provision` — seed everything on an empty DB (skips if an org already exists).
- `npm run db:import-hsbc` — re-import HSBC (wipes and reloads org data).
- `npm run db:seed:fgd` — reseed focus groups, observations and themes.
- `npm run db:derive` — regenerate TNI programmes and the locked calendar from current data.
- Regenerate `prisma/data/hsbc.json` from the source workbook:
  `python3 prisma/data/xlsx2json.py "<path>/HSBC_Bank_Employee_Master.xlsx" prisma/data/hsbc.json`
