# Edstellar TNA / TNI Engine — Demo Video Script

*A shot-by-shot recording script for a ~12-minute product walkthrough video. Each scene gives the **screen/action** (what to do on camera) and the **voiceover** (what to say). Timecodes are cumulative targets, not hard cuts.*

> Companion: **[`WALKTHROUGH.md`](./WALKTHROUGH.md)** — the same journey as a written guide, with all the background detail.

---

## Before you hit record — pre-flight checklist

- [ ] **Server up:** `npm run dev`, confirm it's serving on **`http://localhost:3001`** (port 3000 may be taken).
- [ ] **Data seeded:** you should see **HSBC Bank**, 291 employees, framework **v1 locked**. If not, run `npm run db:provision`.
- [ ] **AI key set:** `ANTHROPIC_API_KEY` in `.env.local` — the TNA narrative and learning-path scenes call **real Claude** live. (No key = those buttons show *"AI key not set"* and the live-AI moments won't fire.)
- [ ] **TNA is in Draft** (no narrative yet) — this is deliberate; Scene 8 generates it live. Don't pre-run it.
- [ ] **Browser:** full-screen, ~1440px wide, 100% zoom. Close other tabs. Hide bookmarks bar.
- [ ] **Log out** of any session so you start clean on the login screen.
- [ ] Have all six credentials on a sticky note (below) — you'll sign out/in three times.

### Credentials cheat-sheet — password for all: `Password123!`
| When you need… | Sign in as |
|---|---|
| The full admin pipeline (Scenes 2–9, 11) | `admin@edstellar.local` |
| To lock the TNA (optional, Scene 8) | `hr@edstellar.local` |
| The manager portal (Scene 10) | `manager@edstellar.local` *(Vikram Osborne)* |
| The employee portal (Scene 10) | `employee@edstellar.local` *(James Sharma)* |

### Recording tips
- **Move the cursor deliberately** — pause on a control for ~1s before clicking so viewers can follow.
- **Let AI moments breathe.** When you click *Generate AI narrative* (Scene 8) and *Generate path* (Scene 9), keep talking over the "*Working…*" / "*Sequencing…*" spinner — that live wait *is* the proof it's real.
- **Don't fill every second.** Short silences on a data-rich screen are fine.
- **Avoid destructive clicks on camera:** don't submit the Setup wizard, don't Cancel a session, don't Deactivate a user. Those trigger real writes/confirms.

---

## Runtime map (target ≈ 12:00)

| # | Scene | In | Out |
|---|---|---|---|
| 0 | Cold open / title | 0:00 | 0:20 |
| 1 | Sign in · the three portals | 0:20 | 1:05 |
| 2 | Dashboard — the cycle at a glance | 1:05 | 2:00 |
| 3 | Framework — the reference spine | 2:00 | 3:25 |
| 4 | Survey — instrument, tracking, analysis | 3:25 | 4:45 |
| 5 | Focus Groups — capture → AI synthesis → triangulation | 4:45 | 6:05 |
| 6 | Consolidation & Gap Analysis | 6:05 | 7:35 |
| 7 | TNA Report — **live AI narrative** + lock | 7:35 | 8:45 |
| 8 | TNI & Programmes + Roadmap | 8:45 | 9:45 |
| 9 | Learning Paths (**live AI**) + Calendar | 9:45 | 11:05 |
| 10 | The other portals — Manager & Employee | 11:05 | 11:55 |
| 11 | Governance & trust (RBAC · AI · Activity) | 11:55 | 12:35 |
| 12 | Close | 12:35 | 12:55 |

---

## SCENE 0 — Cold open (0:00–0:20)

**Screen:** Title card (or a slow zoom on the login screen — the Edstellar mark and the strapline *"Single-cycle Training Needs Analysis & Identification"*).

**VO:**
> "Most training plans start with a guess. This one starts with evidence. This is the Edstellar TNA/TNI Engine — it takes an organisation from a raw employee list to a ranked, defensible training plan and a locked delivery calendar, in a single cycle. Let me show you the whole journey, running on real data."

---

## SCENE 1 — Sign in · the three portals (0:20–1:05)

**Screen / actions:**
1. On the login screen, type `admin@edstellar.local` / `Password123!`. Click **Sign in**.
2. Land on the **Dashboard**. Briefly point the cursor at the **top bar**: the breadcrumb *HSBC Bank*, the cycle chip *… · Framework v1*, and your name + **Programme Admin** role.

**VO:**
> "Everyone signs into the same system, but what you see depends on your role. There are three portals — an admin portal for the programme team, a manager portal scoped to a team, and an employee portal scoped to just you. That scoping isn't cosmetic — it's enforced in the data layer, so a manager can't reach another team's data even if they tried. I'm signed in as the Programme Admin, so I get the full pipeline. We're looking at a worked cycle for a bank — HSBC — with 291 employees."

---

## SCENE 2 — Dashboard: the cycle at a glance (1:05–2:00)

**Screen / actions:**
1. Pan slowly down the **Cycle overview**.
2. Point at the **Pipeline** rail — the ten stages, Setup through Calendar.
3. Point at the KPI row: **Employees in scope · Skills / competencies · Critical (C1) skills · Average gap**.
4. Point at **Top prioritised needs** and **Workforce by department**.

**VO:**
> "This is mission control. The pipeline rail across the top shows exactly how far the cycle has progressed — setup, import, framework, survey, analysis, focus groups, and on through to the calendar. The KPIs tell me the population size, how much of the framework is business-critical, and the average gap. And down here, the top prioritised needs and the shape of the workforce by department — Digital Engineering is the biggest at 69 people. One screen, whole cycle. Now let's walk the pipeline itself."

---

## SCENE 3 — Framework: the reference spine (2:00–3:25)

**Screen / actions:**
1. Left nav → **Framework**. Note the status chip **Framework v1 · locked**.
2. Click the **Rebuild / add** (or **Build**) tab to reveal **"Build the framework with AI"** with the *Claude* chip and the two textareas. *Don't rebuild* — just show it.
3. Back to the **Skills (42)** tab. Point at the **Reference key** (proficiency + criticality). Click one C1 skill row — e.g. **Kubernetes & Containerisation** — to open the **Required by role** drill. Close it (×).
4. Click the **By role (30)** tab, pick any role, show the required-level tiles.
5. Click the **Governance** tab. Point at the **Version history** and the **Approve & lock framework** control, and read the note *"Only the HR Head can lock the framework."*

**VO:**
> "Everything downstream measures against the framework, so we build it first. Claude reads the client's job descriptions and competency framework and turns them into a structured skills dictionary — domains, skills, roles, and the required level for each skill in each role — flagging anything ambiguous for human review. Here that produced 7 domains, 42 skills across 30 roles. Twenty-three of those 42 skills are C1 — business-critical — and that criticality is what lets us later say a gap *matters*, not just that it exists. Once it's agreed, the HR Head locks and versions it — notice I'm an admin, so I *can't* lock it. From here on, everyone's measured against the same ruler, and we can prove what that ruler was."

---

## SCENE 4 — Survey: instrument, tracking, analysis (3:25–4:45)

**Screen / actions:**
1. Left nav → **Survey**. On **Configure & deploy**, point at the chip *"auto-generated from Framework v1"* and the per-role question-count table.
2. Use the **Actual survey preview** panel: pick a role, toggle **Respondent view** to show the real questions (skills + competency statements).
3. Click **Track completion** — show Self/Manager completion KPIs and **Completion by department**.
4. Click **Survey analysis** — scroll the four numbered sections, landing on **"Top flagged gaps"** and the auto-built **"Gaps to probe in focus groups — the FGD agenda"**.

**VO:**
> "The survey builds itself from the locked framework — no hand-writing questions, and every role gets exactly the right ones. We collect two views of every person: their own self-assessment and their manager's rating. That's deliberate — two independent views is what makes a *perception gap* measurable later. This cycle captured over 5,600 ratings. The analysis tab gives us the first read on where the gaps are — and, neatly, it auto-drafts the agenda for the focus groups: here are the gaps worth probing with real people. Which is exactly where we go next."

---

## SCENE 5 — Focus Groups: capture → AI synthesis → triangulation (4:45–6:05)

**Screen / actions:**
1. Left nav → **Focus Groups**. Note the amber anchor *"These groups probe the survey's findings."*
2. **Participants & groups** tab: show the KPIs (Groups · Participants · Observations · Themes) and the 6 groups.
3. **Capture & synthesis** tab: show the **Add an observation** form (Direction / Root cause / Severity / evidence note *"no names"*) and the **"Extract observations with AI"** and **"Synthesise all observations into themes"** buttons (*Claude* chip). *Don't re-synthesise* — it's already done.
4. **Themes & triangulation** tab: point at the KPI row — **Corroborates · Contradicts (non-training) · Extends (net-new)** — then click the **Contradicts** filter chip to isolate those cards. Open one and show its root cause.

**VO:**
> "The survey tells us *what*; focus groups tell us *why*. A facilitator runs sessions with a client-selected 10% sample and captures structured observations — no names, just evidence. Claude then clusters those into themes and, crucially, triangulates each one against the survey. Watch this: fourteen observations became twelve themes. Seven *corroborate* the survey. One *extends* it — something the survey never even asked about. And four *contradict* it — and when we open those, the root cause isn't a skill at all. Two are tooling problems, two are broken processes. That distinction is worth real money: you don't fix a broken tool by sending people on a course. Those get routed out of the training plan entirely."

---

## SCENE 6 — Consolidation & Gap Analysis (6:05–7:35)

**Screen / actions:**
1. Left nav → **Consolidation**. Pick an employee; point at a row's **Source trace** pills (`self N` · `mgr N` · `FGD ×n`) and the **Triangulation** column.
2. Left nav → **Gap Analysis**. On **Proficiency gap**, show the **Role × skill matrix**. Click a hot cell → the role×item drill (level descriptors + people). Close.
3. Click a gap row → the **employees behind the gap** drill (with the FGD triangulation banner if shown). Click a person → their **individual gap profile** with the **Δ perception** column. Close.
4. Click the **Perception gap** tab; point at the three buckets — **Aligned · Over-confident · Under-confident**.

**VO:**
> "Now we reconcile the two evidence streams into one need set per person — and every need carries its receipts: this came from the self-rating, the manager, and a focus group. Total traceability. Gap Analysis then lets us see the gaps three ways — by skill, by role, and right down to the individual — with a coverage flag so we never over-read thin data. And separately, the perception gap: where do people's self-views diverge from their managers'? The over-confident need calibration; the under-confident might be under-used. Neither of those is a training problem — and the engine knows the difference."

---

## SCENE 7 — TNA Report: live AI narrative + lock (7:35–8:45)

**Screen / actions:**
1. Left nav → **TNA Report**. Note the **Draft** chip. Scroll the section headings so viewers see the report shell (Executive overview is empty: *"No AI narrative yet."*).
2. Click **Generate AI narrative**. **Let the "*Working…*" spinner run** — narrate over it.
3. When it lands, scroll the **Executive overview**, **Top findings**, **Top recommendations**, then the **Prioritised needs — ranked training matrix**.
4. *(Optional live sign-off:)* sign out, sign in as `hr@edstellar.local`, return to TNA, click **Approve & lock**, show the *"✓ Approved & locked"* banner. If you skip this, just point at the button and read the *HR-Head-only* note.

**VO (start before clicking, continue over the spinner):**
> "This is the deliverable a sponsor actually reads. The report shell is assembled from everything upstream — but the executive overview is written live by Claude. I'll click Generate now… and while it thinks, note that it can only narrate what the data actually says — it's grounded in the real numbers, not boilerplate. …And there it is: findings and recommendations, drawn straight from the gaps. Below, the ranked training matrix — needs ordered purely by the *importance* of the gap: how big, how critical, how many people. Kubernetes and Application Security come out on top. Finally, the HR Head approves and locks it — a fixed, dated record of what was decided and why."

---

## SCENE 8 — TNI & Programmes + Roadmap (8:45–9:45)

**Screen / actions:**
1. Left nav → **TNI & Programmes**. On **Programmes (32)**, point at the top cards — **Kubernetes & Containerisation (24 people)**, **Application Security & Secure Coding (26)** — showing the priority band, criticality and headcount pill.
2. Click the **Non-training** tab; show a card with its *Contradicts* tag, root cause, recommended action and *→ owner* route.
3. Left nav → **Roadmap**. Show the **4-quarter grid** with programmes placed by priority. Toggle **Budgeting (optional)** on; drag the **Total training budget** slider to show Pot / Allocated / Remaining update live.

**VO:**
> "Individual needs don't buy training — programmes do. So the engine deduplicates hundreds of individual needs into 32 ranked programmes, each sized by headcount and ordered by priority. And remember those contradicted focus-group findings? Here they are — routed to non-training owners, not the training budget. The roadmap then lays the programmes across the year by priority. Turn on budgeting and I can pull the pot up or down and instantly see what fits and what has to defer — all in the client's currency, pounds. This feeds straight into the calendar."

---

## SCENE 9 — Learning Paths (live AI) + Calendar (9:45–11:05)

**Screen / actions:**
1. Left nav → **Learning Paths**. Pick an employee. Click **Generate path**. **Let the "*Sequencing…*" spinner run** — narrate over it.
2. When the timeline renders, point at a **prerequisite** tag, the **L# → L#** badges, the **quarter** pills, and one step's **Accept / Modify / Manual** control (click **Modify** to reveal the inline selects, then **Done** or leave it).
3. Left nav → **Training Calendar**. Note the **Locked** chip. Show **Department-wise** — the 12-month **Gantt** with session bars coloured by criticality and the shaded **blackout band** (Jul–Sep).
4. Toggle **Month-wise** to show the table (Programme · Cohort · Dates · Delivery · Headcount · Status). Click a session bar → the read-only session drill. Close.
5. Point at the header: **Export CSV · iCal · LMS sync** (enabled because it's locked).

**VO (start before clicking, continue over the spinner):**
> "A ranked list still isn't something a person can *follow* — it needs sequence and pacing. So Claude sequences each person's needs into a learning path: prerequisites first, spread across quarters, paced to the training days they actually have. …And here's the path. Notice this step is flagged a prerequisite, so it comes first — and every step is Accept, Modify, or Manual. The AI proposes; the human decides. Finally, the training calendar. It's generated from the roadmap, re-flowed around blackout windows — see this shaded band, July to September, where no sessions land — and then locked. Thirty-two sessions, January to November 2027, delivered as classroom, coaching and blended. Because it's locked, it exports straight to CSV, iCal, or an LMS. That's the full cycle — from raw list to booked calendar."

---

## SCENE 10 — The other portals: Manager & Employee (11:05–11:55)

**Screen / actions:**
1. Sign out. Sign in as `manager@edstellar.local`. Land on **Team overview** — point at Team size / Assessed / Avg gap. Click **Team gaps** (only this team's people appear).
2. Sign out. Sign in as `employee@edstellar.local`. Land on **My assessment**. Click **My skills & gaps**, then **My learning path** — the same path engine, fixed to just this person.

**VO:**
> "Same cycle, three audiences. Signed in as a manager — Vikram — I only ever see my own team; the data layer guarantees it. My reports, their gaps, their plans. And as an employee — James — I see just myself: my self-assessment, my current level versus what my role requires, and my personalised learning path for the year. One source of truth, re-projected safely for whoever's looking."

---

## SCENE 11 — Governance & trust (11:55–12:35)

**Screen / actions:** *(Sign back in as `admin@edstellar.local`.)*
1. Left nav → **Users & Access** → **Permission matrix**. Pan across the grid (roles × actions, F/A/E/V + scope O/T/D).
2. Left nav → **AI & Deployment**. Show the four mode cards (**Standard · Private AI · Air-gapped · No-AI**) and the **Per-step AI use** list with Accept/Modify controls.
3. Left nav → **Activity Log**. Scroll the immutable feed (When · Actor · Area · Action).

**VO:**
> "None of this is trustworthy unless it's governed. Here's the actual permission matrix — every action, every role, with data scope down to own/team/department — the same policy the app enforces, shown not just claimed. Here's the AI control room: run it standard, private, air-gapped, or fully off, and every AI step is human-in-the-loop with a full audit trail. And every meaningful action in the whole cycle is written to an immutable activity log. Evidence in, evidence out — and a record of everything in between."

---

## SCENE 12 — Close (12:35–12:55)

**Screen:** Return to the **Dashboard** (or a title card).

**VO:**
> "That's the Edstellar TNA/TNI Engine: one governed cycle that turns a workforce and a job architecture into a ranked, defensible training plan, personalised learning paths, and a locked, exportable calendar — with real AI doing the interpretation and humans keeping control at every step. Thanks for watching."

---

## Optional add-ons (if you want a longer cut)

- **Setup & Import (insert after Scene 2, +1:30):** open **Organisation Setup** to show the template-driven wizard and **Data Import** to show the dry-run preview + Data Context Meter. **Do not submit either** — narrate them as "this is how a new engagement begins" and how bad data is caught before it contaminates the analysis.
- **Live focus-group synthesis (extends Scene 5):** if you want to show synthesis actually running, add a fresh observation and click **Synthesise** — but this changes the seeded theme counts, so only do it on a throwaway DB.
- **Draft → lock calendar (extends Scene 9):** as HR Head, **Unlock** the calendar, edit a **blackout window**, hit **Re-flow** to watch sessions move around it, then **Approve & lock** again. Powerful, but re-locks the demo state.
- **Employee raises a request (extends Scene 10):** in **My assessment**, add a **development request**; then back in admin **TNI → Employee requests**, show it consolidated and matched. (Adds one real row.)

## The 5-minute cut

If you only have five minutes, keep Scenes **0, 2, 3, 5, 7, 9, 12** — that's the spine: dashboard → framework → focus-group triangulation → live TNA narrative → learning path + locked calendar → close. Drop 1, 4, 6, 8, 10, 11.
