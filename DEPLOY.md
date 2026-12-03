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

---

# Deploying to Vercel

The repo includes a [`vercel.json`](./vercel.json): it installs dev dependencies, generates the
Prisma client, runs `prisma/migrate-all.ts` (all organisation schemas + library seed) and builds.
Region is `cle1` (Cleveland), next to the Neon project in `aws-us-east-2` — keep them together.

1. **Database** — Neon project `autumn-sunset-56625179` (`aws-us-east-2`), declared in `neon.ts`
   (Postgres + the private `tna-docs` bucket). `neon env pull --file .env.neon.local` writes the
   values. Set **`DATABASE_URL` = pooled** string (app traffic; `pgbouncer=true` is added
   automatically) and **`DATABASE_URL_UNPOOLED` = direct** string (`prisma migrate deploy` and
   migrate-all use it — migrations fail through the pooler). Set `TENANT_POOL_SIZE=1` or `2`. To move existing data: `pg_dump --no-owner -Fc $RENDER_URL > tna.dump` then
   `pg_restore --no-owner -d $NEON_DIRECT_URL tna.dump` (direct URL, not pooled).
2. **File storage** — Neon Object Storage: add `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`,
   `AWS_ENDPOINT_URL_S3`, `AWS_REGION` (from the env pull) and `STORAGE_BUCKET=tna-docs` to Vercel.
   (Vercel Blob via `BLOB_READ_WRITE_TOKEN` also works, as a fallback.) Files uploaded on Render
   are not copied; re-upload any still needed.
3. **Import the project** — vercel.com → Add New → Project → this GitHub repo. The build settings
   come from `vercel.json`.
4. **Environment variables** — `DATABASE_URL`, `SESSION_SECRET` (32+ chars), `ANTHROPIC_API_KEY`,
   `ANTHROPIC_MODEL`, `HRIS_SECRET_KEY` (copy the Render value, or saved HRIS credentials can't be
   decrypted), `EDSTELLAR_ADMIN_EMAIL`, `EDSTELLAR_ADMIN_PASSWORD`, `SMTP_HOST/PORT/USER/PASS`,
   `MAIL_FROM`, `TENANT_POOL_SIZE`, `AI_ZDR_CONFIRMED`, `NODE_ENV=production`, and
   `APP_URL=https://<your Vercel domain>` (used in emailed links).
5. **Plan** — use **Pro**. AI and import routes declare `maxDuration = 300` (5 min); Hobby is
   non-commercial only.

Serverless notes (what changed for Vercel):
- Background jobs (`lib/jobs/runner.ts`) and invitation emails run through Next's `after()`
  (`lib/jobs/background.ts`), so the function stays alive until they finish (max 5 min).
- Uploads use `lib/storage.ts`: Neon Object Storage (AWS_* vars) → Vercel Blob → local disk.
- New-organisation onboarding runs `prisma migrate deploy` at runtime; `next.config.mjs` bundles the
  Prisma CLI and migrations into `/api/onboard` and `/api/platform/tenants` for that.
