# Edstellar — TNA / TNI Engine

Single-cycle **Training Needs Analysis / Identification** platform, built to `Edstellar_TNA_TNI_BRD_v1.8.docx` and the approved HTML UX prototype. Runs entirely on **localhost**.

## Stack

- **Next.js 15** (App Router, TypeScript) — Admin / Manager / Employee portals + API routes
- **Prisma + PostgreSQL** — local via `docker compose`, deployed on Render's managed Postgres
- **Auth**: email/password (iron-session) with 6 roles; **RBAC + row-level data scope enforced at the data layer** (BRD §11)
- **AI**: real Claude API via `@anthropic-ai/sdk` (`lib/ai/provider.ts`), behind a graceful no-key fallback
- **Design system**: BRD §12 tokens (`styles/tokens.css`) + component CSS ported from the prototype (`styles/globals.css`)

## Getting started

```bash
docker compose up -d            # local PostgreSQL on :5432
npm install
cp .env.example .env.local      # set DATABASE_URL, SESSION_SECRET, (optional) ANTHROPIC_API_KEY
cp .env.local .env              # Prisma CLI reads .env
npm run db:migrate:deploy       # create the schema
npm run db:provision            # seed bootstrap accounts + the HSBC dataset (idempotent)
npm run dev                     # http://localhost:3000 (or next free port, e.g. 3001)
```

> If port 3000 is busy, Next picks the next free port and prints it (e.g. `http://localhost:3001`).
> **Deploying?** See [`DEPLOY.md`](./DEPLOY.md) — a one-click Render Blueprint (`render.yaml`).

### AI features

Set `ANTHROPIC_API_KEY` in `.env.local` to enable JD parsing, focus-group synthesis, deduplication, learning-path and report narrative. Without a key, AI endpoints return a clear "AI not configured" response and the rest of the app keeps working. Default model: `claude-opus-5` (change `ANTHROPIC_MODEL` to trade capability for cost).

## Bootstrap accounts

Created by `npm run db:seed`. Password for all: **`Password123!`**

| Role | Email | Portal |
|---|---|---|
| Programme Admin | `admin@edstellar.local` | Admin |
| HR Head | `hr@edstellar.local` | Admin |
| Department Head | `depthead@edstellar.local` | Manager |
| Manager | `manager@edstellar.local` | Manager |
| Employee | `employee@edstellar.local` | Employee |
| Focus Group Facilitator | `facilitator@edstellar.local` | Admin |

The business database starts **empty** — the real Setup → Import → Framework flows create the org, employees and framework.

## Useful scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build (typecheck + compile) |
| `npm run db:migrate` | Apply/generate Prisma migrations |
| `npm run db:seed` | Seed bootstrap accounts |
| `npm run db:studio` | Prisma Studio (inspect the DB) |
| `npm run db:reset` | Reset DB + re-run migrations & seed |

## Build status — all phases complete ✅

The full golden path runs end-to-end on localhost:

0. **Foundation** — scaffold, auth, RBAC + row-level scope, design system, app shell, cross-cutting services
1. **Setup & Data Import** — 5-step org wizard, employee importer, sanitisation engine, Data Context Meter
2. **Framework** — AI JD parsing → skills dictionary/role map/competencies, authoring + taxonomy, flag queue, sign-off/lock/version
3. **Survey** — auto-built instrument, self + manager Team Assessments, completion tracking, perception gap
4. **Survey Analysis + Focus Groups** — first-cut findings + gaps-to-probe agenda; AI theme synthesis + triangulation
5. **Consolidation + Gap Analysis + weighted TNA + Non-Training** — 3 gap types, matrices, drill-down, AI report narrative, approve/lock
6. **TNI + Development Plans + Learning Paths + Roadmap** — programme demand, IDPs (3 levels), AI capacity-aware paths, budgeting
7. **Training Calendar** — draft → constraints → lock, spanning Gantt, session status, CSV/iCal export + LMS-sync hook
8. **Cross-cutting** — Dashboard, Analytics, Edstellar Services, AI & Deployment, Users & Access, Activity Log

### Suggested walkthrough
Log in as `admin@edstellar.local`, then: **Organisation Setup** → **Data Import** (download the CSV template in the employee importer) → **Framework** (Build with the pre-filled sample JD → resolve flags → log in as `hr@edstellar.local` to lock) → **Survey** (deploy) → self-assess as `employee@edstellar.local`, rate as `manager@edstellar.local` → **Survey Analysis / Gap Analysis / TNA** (generate AI narrative, HR Head locks) → **TNI** (generate programmes) → **Learning Paths** (generate) → **Roadmap** → **Training Calendar** (generate → constraints → HR Head locks → export).

> AI features (JD parsing, focus-group synthesis, TNA narrative, learning paths) use the real Claude API. Set `ANTHROPIC_API_KEY` in `.env.local`.
