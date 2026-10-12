# Edstellar TNA / TNI Engine — Product Walkthrough

*A guided, screen-by-screen tour of the platform. Written for stakeholders and demo audiences — it explains **what each screen is, what it does, and why it matters**, using the real data currently loaded in the app.*

> Companion document: **[`DEMO_VIDEO_SCRIPT.md`](./DEMO_VIDEO_SCRIPT.md)** — a shot-by-shot recording script if you want to film the same journey.

---

## 1. What this is, in one paragraph

The **TNA / TNI Engine** takes an organisation from *"we think our people have skills gaps"* to *"here is the ranked, evidence-backed training plan, the personalised learning paths, and the locked delivery calendar"* — in a single, auditable cycle. It ingests the workforce and the job architecture, builds a **locked competency framework** as the reference spine, runs **self + manager assessments** and **facilitated focus groups**, then uses those two evidence streams to produce a **Training Needs Analysis (TNA)**, a deduplicated set of **training programmes (TNI)**, individual **development plans and AI-sequenced learning paths**, and finally a **12-month training calendar**. Real Claude AI does the heavy interpretation work (parsing job descriptions, synthesising focus-group notes, writing the report narrative, sequencing learning), but **every AI step is reviewable and reversible**, and the whole system is governed by role-based access with row-level data scope.

---

## 2. How to read this guide

Each screen below is written as three quick beats:

- **What you're looking at** — the screen and its main controls.
- **What it does** — the mechanics.
- **Why it matters** — the business value / the "so what".

Wherever a number appears (e.g. *32 programmes*), it is the **actual value currently in the demo database**, not a placeholder.

---

## 3. The demo environment

The app is running locally on **`http://localhost:3001`**, seeded with a realistic, fully-worked cycle for a fictional banking client, **HSBC Bank**.

| The dataset at a glance | Value |
|---|---|
| Organisation | **HSBC Bank** · Banking & Financial Services · reporting currency **GBP** |
| Employees in scope | **291** across 20+ departments (largest: Digital Engineering, 69) |
| Competency framework | **7 domains · 42 skills · 20 competencies · 30 roles** — locked as **v1** |
| Skill-to-role mappings | 149 role-skill + 236 role-competency required-level mappings |
| Assessment | 1 survey (now **closed**): **582 responses · 5,631 ratings** (self + manager) |
| Focus groups | **6 groups · 29 participants (~10%) · 14 observations → 12 themes** |
| Output | **32 training programmes**, a locked **32-session** calendar (Jan–Nov 2027) |

**The 7 domains:** Technology · Cloud & DevOps · Data & AI · Cybersecurity · Risk & Regulatory · Banking Domain · Process & Operations.

### Sign-in accounts

All six accounts share the password **`Password123!`**. The portal you land in is decided by your **role** — there is no in-app "switch role" button, so to see another portal you sign out and sign back in as a different account.

| Account | Role | Lands in |
|---|---|---|
| `admin@edstellar.local` | Programme Admin | **Admin** portal (full pipeline) |
| `hr@edstellar.local` | HR Head | **Admin** portal (+ the *approve & lock* powers) |
| `facilitator@edstellar.local` | Focus Group Facilitator | **Admin** portal (focus-group tools) |
| `manager@edstellar.local` | Manager (*Vikram Osborne*) | **Manager** portal (own team only) |
| `depthead@edstellar.local` | Department Head | **Manager** portal (whole department) |
| `employee@edstellar.local` | Employee (*James Sharma*) | **Employee** portal (self only) |

The **login screen** itself is minimal: the Edstellar mark, the strapline *"Single-cycle Training Needs Analysis & Identification. Sign in to your portal."*, a **Work email** + **Password** field, and a **Sign in** button.

---

## 4. The cast — 6 roles, 3 portals, real access control

Access isn't cosmetic — it's **enforced at the data layer**, so a manager literally cannot fetch another team's data even by manipulating the URL.

- **Admin portal** (Programme Admin, HR Head, Facilitator) — the full engine: setup, import, framework, survey, focus groups, all analysis, planning, calendar, and settings.
- **Manager portal** (Manager, Department Head) — a **team-scoped** view: assess your reports, see their gaps, plans and paths. A Manager sees their direct reports; a Department Head sees the whole department.
- **Employee portal** (Employee) — a **self-scoped** view: complete your assessment, see your own gaps, plan and learning path.

Two powers are reserved for the **HR Head** specifically: **locking the framework** and **approving & locking the TNA report**. The Programme Admin runs everything else but is deliberately blocked from those sign-offs (you'll see the "*Only the HR Head can…*" note on those screens).

The **top bar** on every screen shows: a breadcrumb (`HSBC Bank › <current screen>`), the active-cycle chip (`<cycle> · Framework v1`), a notifications bell, and your name + role with a sign-out control.

---

## 5. The golden path at a glance

The engine is a pipeline. The Admin dashboard tracks progress along a **10-stage rail**:

```
Setup → Import → Framework → Survey → Analysis → Focus Groups → TNA → TNI → Roadmap → Calendar
```

Reading the full journey end to end, with the analysis and planning steps expanded, it's:

**Set up the org → Import the workforce → Build & lock the Framework → Run the Survey → Run Focus Groups → Consolidate & triangulate → Analyse Gaps → Produce the TNA → Derive TNI programmes → Build Development Plans → Sequence Learning Paths → Lay out the Roadmap → Lock the Training Calendar.**

The rest of this document walks that path screen by screen, then covers the cross-cutting governance screens and the Manager/Employee portals.

---

## 6. Screen-by-screen tour

### 6.0 Dashboard — *Cycle overview* (Admin home)

- **What you're looking at.** The landing screen for admins. A **Pipeline** card with the 10-stage rail and a "*N of 10 stages*" chip; a KPI row — **Employees in scope · Skills / competencies · Critical (C1) skills · Average gap**; and two panels: **Top prioritised needs** (with a "*TNA report ›*" link) and **Workforce by department** (horizontal bars). A header button jumps straight to **Open gap analysis**.
- **What it does.** Pulls the live state of the whole cycle into one view — how far the pipeline has advanced, the size of the population, how much of the framework is business-critical, and where the biggest needs sit.
- **Why it matters.** It's the "*are we on track?*" screen. A programme lead can see at a glance that the framework is locked, the survey is in, focus groups are synthesised, and 32 programmes are queued — without opening ten screens.

---

### 6.1 Organisation Setup

- **What you're looking at.** A template-driven setup wizard. You pick the **industry and structure**, and the field set adapts (a bank gets banking-shaped fields; a manufacturer wouldn't). You define **grade/pay bands**, add **controlled custom fields**, and capture the **business strategy** the training should serve.
- **What it does.** Creates the Organisation record and its shape — the scaffolding every later step hangs off. (In this demo it's already been run for HSBC Bank; the wizard is where a new engagement begins.)
- **Why it matters.** No two clients have the same org shape. Setup makes the engine *fit the client* instead of forcing the client into a fixed schema.

### 6.2 Data Import

- **What you're looking at.** An import hub with three methods (Excel/CSV, HRIS sync, manual), a **column auto-map** step, a **sanitisation rule engine**, and — crucially — a **dry-run preview** with a **Data Context Meter** *before* anything is written.
- **What it does.** Loads the employee master (here, 291 HSBC employees), auto-links each person to their reporting manager, and scores data quality/completeness so you know how much to trust what follows.
- **Why it matters.** "Garbage in, garbage out" is the classic TNA failure. The dry-run + sanitisation means you catch bad data *before* it contaminates the analysis, and the completeness meter sets honest expectations about confidence.

### 6.3 Framework — *the reference spine*

- **What you're looking at.** The competency framework, shown with a persistent **Reference key** (the proficiency and criticality scales) and tabs: **Skills (42) · Competencies (20) · By role (30) · Governance**, plus a **Rebuild / add** panel.
  - **Build the framework with AI** (a "Claude" chip): paste in **job descriptions** and an optional **competency framework**, and Claude parses them into domains, skills, roles, required levels and mappings — flagging anything ambiguous into a review queue.
  - **Skills** tab: domains on the left, a skill table (Skill · Typical required · Criticality · Roles) on the right; click any skill for a drill showing **Required by role**.
  - **By role** tab: pick a role and see its required skills and competencies with tiles (Skills required · Competencies required · Critical (C1) · Total requirements).
  - **Governance** tab: the **flag-resolution queue**, **version history**, and **Sign-off & lock** — with **Approve & lock framework** reserved for the HR Head.
- **What it does.** Turns unstructured JDs and a client framework into a **canonical, versioned skills dictionary** with a required level for every skill in every role — then **locks** it so the rest of the cycle measures against a fixed, agreed reference.
- **Why it matters.** This is the backbone. **23 of the 42 skills here are C1 (Critical)** — the framework is what lets the engine later say *"this gap matters because the skill is business-critical for this role."* Locking + versioning means everyone is measured against the same ruler, and you can prove what that ruler was.

> **Scales used everywhere:** Proficiency — **L1 Awareness · L2 Working · L3 Practitioner · L4 Advanced · L5 Expert**. Criticality — **C1 Critical · C2 High · C3 Standard · C4 Low**.

### 6.4 Survey

- **What you're looking at.** Tabs: **Configure & deploy · Track completion · Survey analysis**.
  - **Configure & deploy**: the instrument is **auto-generated from the locked framework** — a table shows, per role, how many skill and competency questions it produces and the total. You choose the rating sources (**Self-assessment**, **Manager rating**; 360° is marked out of scope for this cycle), preview the *actual* survey in either **Respondent** or **Admin** view, then **Deploy**.
  - **Track completion**: KPIs (Self completion · Manager completion · Invited · Status) and a **Completion by department** breakdown.
  - **Survey analysis**: four numbered sections — response & data quality, the headline picture (avg gap, material gaps, C1), top flagged gaps, and an auto-generated **FGD agenda** ("gaps to probe in focus groups").
- **What it does.** Builds a role-correct questionnaire straight from the framework, collects **both** the employee's self-view and the manager's view of each person, and turns the raw ratings into a first read on where the gaps are. Here it captured **5,631 ratings across 582 responses**.
- **Why it matters.** Two independent views of the same person is what makes a **perception gap** measurable later. And because the instrument is generated from the framework, you never have to hand-write a survey or worry it's asking the wrong role the wrong questions.

### 6.5 Focus Groups

- **What you're looking at.** (Facilitator's home.) An amber note reminds you *"these groups probe the survey's findings."* Tabs: **Participants & groups · Capture & synthesis · Themes & triangulation**.
  - **Participants & groups**: one click — **Set up focus groups from the population** — builds mixed groups from a client-selected ~10% sample.
  - **Capture & synthesis**: capture structured **observations** (Skill/competency · Direction · Root cause · Severity · evidence note *with no names*), or paste raw notes and let Claude **extract observations** from them. Then **Synthesise all observations into themes** (a "Claude" chip).
  - **Themes & triangulation**: each theme is tagged against the survey as **Corroborates · Contradicts (non-training) · Extends (net-new)**, with the facilitator's judgement dropdowns and a **Confirm** control.
- **What it does.** Adds the qualitative "*why*" behind the survey's quantitative "*what*". Here, **14 observations became 12 themes: 7 corroborate the survey, 4 contradict it, and 1 extends it** with something the survey never asked about. Critically, the 4 contradictions were traced to **root causes** — 2 to **tooling**, 2 to **process** — not skills.
- **Why it matters.** This is what separates a real TNA from a survey dump. When a "gap" is actually a broken tool or a bad process, throwing training at it wastes money. Triangulation routes those cases *out* of the training plan and into **non-training interventions**.

### 6.6 Consolidation & Triangulation

- **What you're looking at.** A per-person reconciliation. KPIs (People with needs · Consolidated needs · Items with FGD themes), an employee selector, and a table per person: **Need · Domain · Req · Current · Gap · Crit · Source trace · Triangulation**. The source-trace pills show exactly where each need came from — `self N`, `mgr N`, `FGD ×n` — and flag `self-only` (lower-confidence) items.
- **What it does.** Merges the survey and focus-group evidence into **one need set per person**, keeping a visible **audit trail** of every source, and holding **contradicted** needs aside for non-training handling.
- **Why it matters.** Defensibility. For any individual you can answer *"why is this on their plan?"* and point to the evidence — the manager rated them below level, the self-rating agreed, and a focus group corroborated it.

### 6.7 Gap Analysis

- **What you're looking at.** Tabs: **Proficiency gap · Perception gap**.
  - **Proficiency gap**: a filterable **Role × skill (or competency) heat matrix**, a **Skill/Competency selector**, department and criticality filters, and an employee look-up. A gap table shows Required · Current · Gap · **Coverage** (flagging low-confidence <60% cells) · Affected · Criticality. **Three drill levels**: click a matrix cell → the role×item detail with level descriptors and the people in scope; click a gap row → the employees behind that gap (with a focus-group triangulation banner); click any person → their full **individual gap profile**, including the **Δ perception** column.
  - **Perception gap**: three buckets — **Aligned · Over-confident · Under-confident** — with a per-item table of average self vs average manager and the delta.
- **What it does.** Shows the gaps three ways — by skill/competency, by role, and by person — and separately surfaces where **self-perception and manager-perception diverge**.
- **Why it matters.** Coverage flags stop you over-reading thin data. And the perception gap is a genuinely useful managerial signal: **over-confident** people need calibration/coaching, **under-confident** people may be under-utilised — neither is a classroom-training problem.

### 6.8 TNA Report

- **What you're looking at.** A formatted report headed *TRAINING NEEDS ANALYSIS · HSBC Bank · <cycle> · Framework v1 · Data cut-off <date>*. Header actions: **Generate AI narrative** and **Approve & lock** (HR Head only). Sections in order: **Executive overview** (the AI narrative, with *Top findings* and *Top recommendations*) · **Headline** (Avg gap · Material gaps · Critical (C1) · Ranked needs) · **Workforce snapshot** · **Prioritised needs — the ranked training matrix** · **Perception gap** · **Triangulation findings** · **Non-training interventions** · **Next steps**.
- **What it does.** Assembles every upstream signal into one board-ready document, and — when you click **Generate AI narrative** — Claude writes the executive overview **grounded in the computed data**, not boilerplate. The ranking is driven purely by the *importance of the gap* (size × criticality × how many people it affects). The HR Head then **approves & locks** it.
- **Why it matters.** This is the deliverable a sponsor actually reads. It's evidence-led (the AI can only narrate what the data says), it's ranked by business impact, and once locked it's a fixed, dated record of what was decided and why.

> In this demo the TNA is still in **Draft with no narrative yet** — so *Generate AI narrative* is a live demonstration of real Claude writing from the real numbers.

### 6.9 TNI & Programmes

- **What you're looking at.** Tabs: **Programmes (32) · Employee requests · Non-training**.
  - **Programmes**: deduplicated **programme demand items** — each a card with domain, target level, intervention type, a **priority band**, criticality, a headcount pill and audience-cohort chips.
  - **Employee requests**: development requests raised by staff, consolidated and matched to candidate programmes (or flagged net-new / individual).
  - **Non-training**: the contradicted findings, each with a recommended non-training action and an owner route (e.g. *→ IT*, *→ OD*).
- **What it does.** Turns hundreds of individual needs into a **short, ranked list of programmes to actually run**, sized by headcount and ordered by priority. Here the top of the list is:

  | # | Programme | Priority | People |
  |---|---|---:|---:|
  | 1 | Kubernetes & Containerisation | 52.4 | 24 |
  | 2 | Application Security & Secure Coding | 50.3 | 26 |
  | 3 | Payments & ISO 20022 Standards | 33.0 | 11 |
  | 4 | Adaptability & Resilience | 25.8 | 33 |
  | 5 | Basel III / IV Capital Reporting | 23.3 | 7 |
  | 6 | Google Cloud Platform | 16.7 | 11 |

- **Why it matters.** Individual needs don't buy training — programmes do. Deduplication answers *"how many courses do we actually need to commission, for whom, and in what order?"* And the non-training tab makes sure you're not booking a course to fix a tooling problem.

### 6.10 Development Plans (IDP)

- **What you're looking at.** A segmented control — **Individual · Department · Organisation** — over the same underlying plan. Individual shows a person's needs with interventions; Department shows needs with the cohort behind each; Organisation shows programmes by headcount and criticality.
- **What it does.** Presents one source of truth at three altitudes: the individual's plan, the manager's roll-up, and the org-wide picture.
- **Why it matters.** The same data serves the employee ("*what am I doing this year?*"), the manager ("*what does my team need?*") and the sponsor ("*what's the org-wide investment?*") — with no re-keying and no drift between versions.

### 6.11 Learning Paths

- **What you're looking at.** A per-employee, AI-sequenced path. A header **Generate path** button, an employee selector, and a numbered **steps timeline** — each step tagged with its item, a level badge (**L# → L#**), an intervention, and a **quarter**, plus **prerequisite** / **modified** tags. Every step has an **Accept / Modify / Manual** control (Modify reveals inline intervention and quarter selects).
- **What it does.** Claude orders each person's needs into a sensible learning sequence — **prerequisites first**, paced against the employee's available training days across four quarters. The human stays in control: accept the AI's step, modify it, or replace it manually.
- **Why it matters.** A ranked list of needs isn't a plan a person can follow — sequence and pacing are what make it actionable. And the Accept/Modify/Manual control is the human-in-the-loop guarantee: the AI proposes, the manager disposes.

### 6.12 Roadmap

- **What you're looking at.** A **4-quarter grid** (Q1–Q4) with programme cards placed by priority, and an optional **Budgeting** toggle that reveals a **Total training budget** slider with Pot / Allocated / Remaining stats and an over-budget warning.
- **What it does.** Sequences the *programmes* (not individuals) across the year by gap importance, and — if you turn budgeting on — lets you see what fits the pot and what has to defer, in the client's reporting currency (**GBP**).
- **Why it matters.** It's the bridge from "*what we need*" to "*what we can afford to run, when*" — and it feeds directly into the calendar.

### 6.13 Training Calendar

- **What you're looking at.** The delivery schedule. Header actions: **Export CSV · iCal · LMS sync** (enabled only once locked) · **Re-flow** (draft only) · **Approve & lock / Unlock**. A **Constraints** panel lets you set **blackout windows**; a view toggle switches between **Department-wise** (a 12-month **Gantt** with session bars coloured by criticality and blackout bands shaded) and **Month-wise** (a table: Programme · Cohort · Dates · Delivery · Headcount · Status). Click any session for a drill to modify dates/facilitator/location or change status (Reinstate / Suspend / Cancel).
- **What it does.** Generates a **draft** schedule from the roadmap, re-flows it around blackout windows, then **locks** it. Here the calendar is **locked**: **32 sessions running 12 Jan – 28 Nov 2027**, delivered as **ILT, coaching and blended**, automatically avoiding the **Jul–Sep blackout**.
- **Why it matters.** This is where the plan becomes real dates people can attend. The **draft → constraints → lock** flow enforces discipline (you can't lock before constraints are set), and once locked it's read-only and exportable straight into an LMS. **This is where the single cycle ends.**

---

## 7. Where the AI actually runs

The engine uses **real Claude** (model `claude-opus-5`) at six specific, high-value points — and nowhere gratuitously:

| Step | What Claude does |
|---|---|
| **JD parsing** (Framework) | Reads job descriptions + client framework → domains, skills, roles, required levels, mappings |
| **Skill canonicalisation** | Collapses synonyms into one canonical skill |
| **Focus-group synthesis** | Clusters structured observations into themes, tags root cause & triangulation |
| **Deduplication** (TNI) | Merges individual needs into programme demand items |
| **Learning-path generation** | Sequences each person's needs, prerequisites first, capacity-paced |
| **Report narrative** (TNA) | Writes the executive overview grounded in the computed data |

Two principles govern all of it, both visible on the **AI & Deployment** screen:

- **Human-in-the-loop everywhere.** Every AI step is **Accept / Modify / Manual**, and there is a full **No-AI mode** that turns the model off entirely while the rest of the app keeps working.
- **Deployment modes.** **Standard · Private AI · Air-gapped · No-AI**, with the data boundary and provider stated plainly, plus an **AI audit trail** of every model action.

---

## 8. Trust & governance (the cross-cutting screens)

These aren't part of the linear pipeline, but they're what make the output *defensible*.

- **AI & Deployment** (`/ai`) — the model, the mode, the data boundary, the per-step controls, and the AI audit trail (see §7).
- **Users & Access** (`/access`) — two tabs: a **user list** (with role assignment and employee-record linking) and the **Permission matrix**: a full grid of every action against every role, with codes for level (**F**ull / **A**pprove / **E**dit / **V**iew) and scope (**O**wn / **T**eam / **D**epartment). This is the same policy the app enforces at the data layer — shown, not just claimed.
- **Activity Log** (`/activity`) — an **immutable audit feed**: When · Actor · Area · Action, filterable by area and actor. Every meaningful mutation across the cycle is here.
- **Analytics** (`/analytics`) — cycle-over-cycle trends (Average gap · Critical needs · Over-confidence) against a seeded prior baseline, clearly labelled **Illustrative** because this is a single-cycle engagement, plus a **live** Gap-by-domain view for the current cycle.
- **Edstellar Services** (`/services`) — a needs-to-offering bridge: **Recommended for you** (offerings suggested *from this cycle's actual findings*), a **Catalogue** (Consulting · Corporate Training · Platforms · Solutions), and a **Request** form. Not a marketplace — a way to act on what the cycle found.

---

## 9. The two other portals

Signing in as a manager or employee shows how the *same* cycle data is re-projected for a different audience — always **scope-limited**.

### Manager portal (`manager@edstellar.local` — *Vikram Osborne*)
- **Team overview** — Team size · Assessed · Avg gap · Development areas.
- **Team assessments** — rate each direct report on the same instrument; a *Rate ›* / *Review ›* action opens the rating form inline.
- **Team gaps** — the gap table, filtered to the manager's reports only.
- **Team plans** / **Team learning paths** — review and edit plans and AI paths for the team.

A **Department Head** sees the same screens widened to the whole department; a **Manager** sees only direct reports. Try opening a teammate outside the team — the data layer refuses it.

### Employee portal (`employee@edstellar.local` — *James Sharma*)
- **My assessment** — the self-assessment form (skills, competency statements, and optional **development requests**).
- **My skills & gaps** — your current level vs your role's required level, per skill/competency.
- **My development plan** — your needs, current → target, with the intervention.
- **My learning path** — your AI-sequenced path, paced to *your* available training days.

---

## 10. Appendix

### A. Screen index (Admin nav order)

| Group | Screens |
|---|---|
| Overview | Dashboard · Analytics |
| Setup | Organisation Setup · Data Import · Framework |
| Assessment | Survey · Focus Groups |
| Analysis | Consolidation · Gap Analysis · TNA Report · TNI & Programmes |
| Planning | Development Plans · Learning Paths · Roadmap · Training Calendar |
| Edstellar | Edstellar Services |
| Settings | AI & Deployment · Users & Access · Activity Log |

### B. Glossary

- **Proficiency levels** — L1 Awareness · L2 Working · L3 Practitioner · L4 Advanced · L5 Expert.
- **Criticality** — C1 Critical · C2 High · C3 Standard · C4 Low. (Drives how heavily a gap is weighted.)
- **Perception gap** — the difference between an employee's self-rating and their manager's rating (Aligned / Over-confident / Under-confident).
- **Triangulation** — how a focus-group theme relates to the survey: **Corroborates** (agrees), **Contradicts** (disagrees → likely non-training), **Extends** (net-new, the survey never asked).
- **TNA vs TNI** — *Analysis* is the ranked, evidenced statement of need; *Identification* turns it into the concrete programmes to run.

### C. Running it yourself

```bash
# Postgres must be up and seeded (see README.md / DEPLOY.md)
npm run dev          # serves on http://localhost:3001 (3000 may be taken)
# open http://localhost:3001  →  sign in with any account above (Password123!)
```

---

*This walkthrough reflects the app and seeded data as of the current build (all 8 phases complete). Figures are read from the live demo database.*
