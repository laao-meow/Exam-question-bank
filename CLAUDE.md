# Question Bank: project notes for Claude

Personal revision app for one user (an A-level student, continuing into university). Personal use only, no other users.
Live at **https://laao-meow.github.io/Exam-question-bank/** (GitHub Pages, deployed by `.github/workflows/deploy.yml` on every push to `main`, ~1 min).

## How to work with this user
- They are not a developer. Explain steps in plain English, give exact click paths, and don't ask them to run terminal commands.
- Before building something new: ask clarifying questions **one at a time**, then give a short plain-English plan and **wait for approval**.
- After each change: build, test in Playwright (desktop + phone viewport), commit, push to `main`, and tell them to reload the app.
- Their data is **not** reachable from a Claude session (it lives in their browsers + their Supabase project). To change data, ship an in-app feature (e.g. the "Add from exam spec" button) rather than editing data directly.
- In past sessions the network policy blocked `*.supabase.co` and `laao-meow.github.io`; `gh run list -R laao-meow/Exam-question-bank` works to check deploys.

## What the app does (agreed spec)
- **Subjects → subcategories** (user-created; a question can have **several subcategories** of one subject).
- **Adding questions:** upload PDFs/images (past papers + mark schemes), drag boxes to crop a whole question (all parts a/b/c… stay one item; multiple boxes allowed across pages), then box the matching mark scheme; enter total marks, subject, subcategories. Original PDFs stay on the device; crops are stored as images. AI-assisted cropping was deferred ("maybe later").
- **Practice:** choose a subject, optionally several subcategories (none = whole subject). Timer = **marks × 45 s** (75% of marks in minutes); pausable; keeps counting into overtime. "Show answer" reveals the mark scheme; user self-marks (0..marks); Skip records nothing.
- **Weighting** (`src/lib/weighting.ts`): per attempt need = marksWeight × fraction lost + timeWeight × overtime fraction (capped at 2). Older attempts fade (half-life, default 14 days). Pick a subcategory ∝ its factor (floor 0.15, never zero), then a question in it ∝ its own factor × spacing (≈1 day recovery if marks lost, ≈7 days if perfect; untried questions get ×1.5). Settings has sliders for both weights + half-life.
- **Home:** streak calendar coloured by **marks attempted** per day relative to the **all-time** daily average (missed days count as zero): white = missed, black = very low → reds → oranges → yellow → greens (≈average) → blues (≥2×). Streak needs ≥1 question/day; days end at local midnight. Days before first use show grey.
- **Stats:** last 7 days / last 30 days / all time (rolling). Per subject and subcategory: marks scored/attempted, %, average time per mark (target 45 s), total time. Table view + pie view (Scored vs lost / Practice share / Lost-marks share); tapping a subject's pie opens its subcategory breakdown.
- **Practice topics:** topics are hidden while answering; after "Show answer" a Topics card lets the user remove (not the last) or add topics; saved immediately.
- **Question packs** (`src/lib/questionPack.ts`, Subjects → "Import question pack"): one `.qbpack` file (`QBPACK1\n<json length>\n<json index><webp bytes>`) holds pre-cropped questions + mark schemes + topic tags. Import matches topics by name or spec code (creates missing), skips questions whose `sourceKey` is already in the bank (re-runnable), saves each question with its images in one transaction. Packs are built offline by `tools/question-pack/` (see its README); **packs/PDFs are never committed or published** (OCR copyright): hand the file to the user privately.
- **Exam / Non official label** (`Question.official`, helper `isExam` in `src/db.ts`): separate from topics. Unset = Exam if it has a `sourceKey` (pack import), else Non official (that's how it applied retroactively). Packs set `official: true`. Add page has a sticky switch (`qb.addOfficial`); Library has a badge, Type filter, "Select" mode with bulk "Mark as Exam/Non official", and the switch in Edit; Practice start screen has an "Include non official questions" on/off switch (default on, `qb.includeNonOfficial`; off = Exam only, stored as `Active.kind`). User considered then dropped a multiple-choice filter: don't add one unless asked, and the switch shows next to Topics after "Show answer".
- **Non official = correct/incorrect only** (Dec 2026): no countdown or marks in Practice (time still recorded), Correct/Incorrect buttons; new ones are saved with `marks: 0` and Add/Edit hide the marks box (switching to Exam asks for marks; bulk "Mark as Exam" skips ones with no marks). `countAttempts()` in `src/lib/stats.ts` turns every non official attempt into 1/1 or 0/1 with no time allowed (by the question's *current* type; old full marks = correct) and is used by weighting, calendar (counts 1 mark), Home and Stats. Stats switch "Include non official questions" (off by default, `qb.statsIncludeNonOfficial`) covers table + pies; time spent always includes them; per-mark time is Exam only.
- **Biology pack delivered (Dec 2026):** 47 OCR papers (A-level H420/01–03 2017–2025 + AS H020/01–02 2016–2025, incl. Nov 2020/21), 760 questions, 3830 marks, every MCQ its own question, inserts attached; tags hand-checked (`biology-tag-overrides.txt`). June 2019 H420/01 Q17 needs Fig. 17.2 from an insert the user didn't upload. Library shows 60 cards at a time ("Show more").
- **Chemistry pack delivered (Dec 2026):** 47 OCR papers (AS H032/01–02 2016–2025, A-level H432/01–03 2017–2025, incl. Nov 2020/21; Paper 2 came in a second zip and was added later: re-import adds only new questions), 759 questions, 3830 marks, tags hand-checked (`chemistry-tag-overrides.txt`), 44/45 topics used (1.1.1 unused). Build with `PACK_SUBJECT=chemistry`.
- **Spec presets** (`src/lib/specPresets.ts`): OCR A Chemistry A H432 (45 topics), OCR A Biology A H420 (31), Pearson Edexcel Maths 9MA0 (19: P1–P10, S1–S5, M6–M9). Subjects page → "Add from exam spec / list" (also paste-a-list). Subcategories sort in spec order (`bySpecOrder`), custom ones after by name.

## Tech
- Vite + React + TypeScript, plain CSS (`src/index.css`). Hash routing (`src/lib/router.ts`).
- Offline-first: Dexie/IndexedDB (`src/db.ts`, schema v3), service worker `public/sw.js`, installable PWA.
- Sync (`src/lib/sync.ts`, `src/lib/cloud.ts`): Supabase email+password auth. One table `public.records` (user_id, kind, id, data jsonb, updated_at, deleted, seq) with RLS + a trigger for "newest updated_at wins" and an increasing `seq` for pulls. Images go to private storage bucket `images/<user_id>/<blob_id>`. Local edits get `_dirty: 1` via Dexie hooks; transactions marked with the `REMOTE` symbol don't re-dirty. SQL: `supabase/schema.sql` (multi-statement) and `supabase/schema-single.sql` (one statement).
- Supabase project details are public by design and built in via `.env.production` (URL `https://hfzmheredyfszvrwcjqw.supabase.co`, publishable key).
- Setup guide for the user: `SETUP.md`.

## Status
1. ✅ Subjects, upload + crop, library
2. ✅ Practice, timer, self-marking, weighting, settings
3. ✅ Streak calendar, stats page
4. ✅ Supabase sync + hosting (SQL already run by the user). **Not yet confirmed by the user that sync works on their real phone + computer**: ask first (asked Dec 2026, no answer yet; the 78 MB Biology import is a good first real test).
4b. ✅ Question pack import + Biology and Chemistry past-paper packs; topic editing in Practice; Exam / Non official label (Dec 2026). Ask the user whether import + sync went smoothly and whether any tags look wrong.
5. ⏳ **Google Drive mistake copies** (next). Agreed details: whenever **any** marks are lost, save to Drive folder `Mistakes/<Subject>/`: an **image** of question + mark scheme **and** a text note (date, score, time taken, subcategories), **and** append an entry to a running Google Doc "<Subject> – Mistakes". Getting the same question wrong again adds a **new** copy. Must queue while offline and upload later. Needs the user to create a Google Cloud OAuth client ID (web app, authorised origin `https://laao-meow.github.io`); write step-by-step instructions.
6. ⏳ Polish, export/import backup file, final setup notes.

## Testing tips
- `npm run build`, then `npx vite preview --port 4173`, drive it with Playwright (pre-installed; `require('playwright')`).
- To test sync without Supabase: run local Postgres (`/usr/lib/postgresql/16/bin`) with stub `auth`/`storage` schemas + `supabase/schema.sql`, and a small Node mock of the Supabase HTTP API (auth token/signup, `/rest/v1/records`, `/storage/v1/object/images/...`; note supabase-js uploads Blobs as multipart form data). Configure the app via Settings → Connect with `http://localhost:54321`.

## Keeping this file up to date
- At the end of every session that changed anything, update this file **and prune it**: record only what a future session needs (decisions, user preferences, current status, next step); collapse finished work to one line; delete resolved troubleshooting, one-off details and anything the code already makes obvious. Keep it under ~120 lines.
- A Stop hook (`.claude/hooks/claude-md-check.sh`, wired in `.claude/settings.json`) reminds Claude once per stop when files changed since CLAUDE.md was last committed. Commit CLAUDE.md together with (or after) the work.
