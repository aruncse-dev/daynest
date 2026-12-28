# DayNest — Product Plan & Claude Code Build Guide

> **Product:** DayNest  
> **Tagline:** Plan your day. Build better habits. Keep your family organised.  
> **Product type:** Mobile-first, offline-first Progressive Web App (PWA)  
> **Initial release:** Local-only, single-device app with multiple family profiles

## 1. Product vision

DayNest is a calm, lightweight personal and family planner. It should help people decide what matters today, follow a few meaningful habits, remember important dates, and see family activities without creating another complicated system to maintain.

**Core UX principle:** Open it for two minutes in the morning and two minutes at night. Avoid unnecessary data entry, screens, notifications, gamification, and configuration.

The supplied `mock-ui.html` is the visual direction and interaction prototype. Treat it as a reference, not production code. Rebuild the UI cleanly in React components.

## 2. Target experience

- Mobile-first layout; comfortable on small Android and iPhone screens.
- Installable PWA with app icon, manifest, and service worker.
- Dashboard is the default landing screen.
- Desktop gets a compact sidebar/top navigation; mobile gets a bottom navigation bar.
- Light theme first; dark theme can follow.
- Warm neutral background, white surfaces, muted sage-green accent, rounded cards, subtle borders, restrained shadows.
- Large readable touch targets (minimum ~44px where practical).
- Quick-add task always easy to reach.
- No account, backend, cloud database, or analytics in v1.

## 3. Navigation / information architecture

1. **Home** — today summary, priority tasks, habits, family overview, upcoming events.
2. **Tasks** — Today, Upcoming, Someday, Completed; priority, due date, assignee, category, recurrence.
3. **Habits** — daily/weekly habits, one-tap completion, history, streaks, monthly heatmap.
4. **Calendar** — month/week agenda; tasks, events, important dates.
5. **Family** — local profiles, assigned tasks, habits, activity overview.
6. **Goals** — personal/family goals, weekly and monthly plans, linked tasks.
7. **Settings** — profiles, theme, backup/restore, data export, app information.

Keep Goals accessible from Home or a secondary menu if five-item mobile navigation is cleaner.

## 4. Dashboard requirements

The Home screen should show, in this order:

- Greeting and current local date.
- Compact stats: tasks completed, habits completed, optional daily progress.
- Today's priorities (only the most relevant 3–5 items).
- Daily habits with one-tap check-off.
- This-week calendar strip and next 1–3 events.
- Family corner: profile avatars and lightweight completion summary.
- One-tap quick add.

Avoid turning the dashboard into a dense analytics page. Do not show a score that shames family members; progress should be informative and encouraging.

## 5. Functional scope

### Tasks

- Create, edit, complete, reopen, archive, and delete.
- Title, notes (optional), due date, optional time, priority, category, assignee, linked goal.
- Views: Today, Upcoming, Someday, Completed.
- Recurrence: daily, weekdays, selected weekdays, weekly, monthly.
- Preserve completion history for recurring tasks. A recurring task should create/represent dated occurrences; checking off today's occurrence must not complete future occurrences.
- Overdue items should be visible but not alarmist.

### Habits

- Create, edit, pause, archive, and delete.
- Frequency: every day or selected weekdays.
- Optional target label (e.g. 20 minutes, 6 glasses).
- One completion record per habit per local calendar date.
- Completion history, current streak, longest streak, monthly heatmap.
- Editing a habit must not rewrite historical completion records.
- Paused/archived habits must not count against current-day completion.

### Calendar

- Month and week views, plus a simple agenda list.
- Display dated task occurrences, events, and important dates.
- Tapping a date opens that day's agenda.
- Use local date-only values for all-day items; avoid UTC conversion bugs.

### Goals and plans

- Goal title, description, owner, target date, status.
- Link tasks to goals.
- Weekly/monthly plan can be a named grouping of tasks and goals.
- Show simple progress based on completed linked tasks; document how progress is calculated.

### Family profiles

- Multiple profiles stored on the same device.
- Profile name, optional emoji/avatar, optional color.
- Assign tasks and habits to a profile.
- Provide per-profile views and a combined family view.
- No child accounts, login, permissions, or remote sharing in v1.
- Do not expose personal profile data to third-party services.

## 6. Recommended stack

- React + TypeScript + Vite
- Tailwind CSS
- shadcn/ui where useful; do not over-componentise
- Lucide icons
- Dexie.js over IndexedDB
- Zustand only for transient UI state; IndexedDB remains source of truth
- vite-plugin-pwa / Workbox for installability and offline app shell
- Vitest + React Testing Library for tests
- date-fns for date operations, with explicit local-date handling

Prefer stable, maintained packages and keep dependencies lean.

## 7. Data model (initial proposal)

Use Dexie schema with versioned migrations. IDs should be UUIDs.

- `profiles`: id, name, avatar, color, createdAt, updatedAt, archivedAt
- `tasks`: id, title, notes, dueDate, dueTime, priority, category, profileId, goalId, recurrenceRule, status, createdAt, updatedAt, archivedAt
- `taskOccurrences`: id, taskId, localDate, status, completedAt
- `habits`: id, title, description, emoji, profileId, scheduleDays, targetLabel, status, createdAt, updatedAt, archivedAt
- `habitEntries`: id, habitId, localDate, completedAt, note
- `events`: id, title, localDate, startTime, endTime, profileId, notes, type
- `goals`: id, title, description, profileId, targetDate, status, createdAt, updatedAt
- `settings`: key, value, updatedAt
- `backupHistory`: id, createdAt, filename, destination, status, errorMessage

Use indexes for profileId, dueDate/localDate, status, and parent IDs as appropriate. Add unique constraints or application-level guards to prevent duplicate habit entries for the same habit/date.

Store dates consistently:

- `localDate` as `YYYY-MM-DD` string.
- Timestamps as ISO strings.
- Never parse a date-only string as UTC and then display it as local time.
- Add tests around midnight, month boundaries, leap years, and daylight-saving changes where relevant.

## 8. Offline-first and PWA

- The app must load after first successful install/load with network disabled.
- Cache the app shell and versioned static assets.
- All user data is written to IndexedDB immediately.
- Show a subtle offline/online indicator; do not block core features offline.
- Handle storage errors and quota errors gracefully.
- Explain that browser data can be cleared by the user/browser and backups are essential.
- Do not cache private user exports or backup files in the service worker cache.
- Add a visible app version and database schema version in Settings.

## 9. Backup and restore — critical

Implement three levels:

1. **Immediate persistence:** every user change saved to IndexedDB.
2. **Manual export/import:** export a versioned JSON file containing all tables and metadata; import validates schema and asks whether to replace or merge.
3. **Optional folder backup:** use the File System Access API when available and explicitly granted by the user. Save dated JSON snapshots to a selected folder. Request permission in a user gesture; handle revoked permissions. Do not promise silent background writes or backups while the browser is closed.

Because browser support varies, provide download-based JSON export as the universal fallback.

Daily snapshot policy:

- On app launch, if a folder is configured and permission is still available, create at most one snapshot per local date.
- Keep a configurable retention count (e.g. last 30 snapshots).
- Never delete the only valid backup.
- Show last backup time, destination, and status.
- Add a “Back up now” action.
- Validate imports before modifying existing data.
- Offer a dry-run summary (profiles, tasks, habits, entries, events, goals).
- Test corrupt JSON, older backup versions, duplicate IDs, empty backup, and interrupted import.

## 10. Privacy and safety

- No login and no backend in v1.
- No external analytics, trackers, or third-party data sharing.
- Do not commit real family data, exports, or backups to Git.
- Include `.gitignore` entries for exports, backups, local data, and environment files.
- Public repository contains code only; local data remains in browser storage.
- Explain that profiles on one device are not remotely synchronised.
- Do not imply that a local-only app provides a secure vault; browser storage is not encrypted by default.

## 11. Delivery phases

### Phase 0 — project foundation

- Create Vite React TypeScript app.
- Configure Tailwind, icons, routing, linting, formatting, tests.
- Establish tokens and reusable primitives.
- Add the mock UI as a visual acceptance reference.

### Phase 1 — UI prototype

- Implement responsive shell and bottom navigation.
- Build Home, Tasks, Habits, Calendar, Family, Goals, Settings screens.
- Use clearly labelled sample data.
- Match the supplied mock UI visual language.
- Verify mobile widths (360px, 390px, 430px) and desktop.

### Phase 2 — local data

- Add Dexie schema and migrations.
- Implement CRUD and autosave.
- Add task occurrences and habit entries.
- Add empty, loading, error, and no-data states.

### Phase 3 — PWA and offline

- Manifest, icons, service worker, install prompt guidance.
- Test airplane mode after first load.
- Test update flow when a new version is deployed.

### Phase 4 — backup / restore

- Versioned JSON export/import.
- Optional folder permission and dated snapshots.
- Restore validation and tests.

### Phase 5 — polish

- Accessibility and keyboard support.
- Dark mode.
- Helpful onboarding and sample-data reset.
- Performance and responsive QA.
- Deployment documentation.

## 12. Acceptance criteria

- User can install DayNest as a PWA on a supported mobile browser.
- Core app opens offline after initial installation.
- Creating/editing/completing tasks and habits persists after refresh and browser restart.
- Family profiles can be created and selected locally.
- Habit history remains correct after editing a habit.
- Recurring task completion affects only the selected occurrence.
- Calendar dates display correctly in the user's local timezone.
- Full JSON export can be imported into a fresh browser and restores all supported records.
- Unsupported folder backup API falls back cleanly to file download.
- No personal data is sent to a server.
- Layout works on small mobile screens without horizontal scrolling.

## 13. Claude Code working instructions

1. Read this file and `mock-ui.html` before coding.
2. First return a concise implementation plan and proposed component tree.
3. Build one phase at a time; do not attempt the entire product in one pass.
4. After each phase, run typecheck, lint, and tests; fix failures before proceeding.
5. Keep the app runnable at every stage.
6. Do not add authentication, cloud sync, finance, health records, chat, AI features, or social features unless explicitly requested.
7. Do not replace IndexedDB with localStorage for primary data.
8. Keep all sample data obviously fictional and provide a reset action.
9. Ask before introducing a dependency with a paid service or account requirement.
10. Update this file's progress checklist as work is completed.

## 14. Initial build checklist

- [x] Phase 0: foundation — Vite + React 19 + TS, Tailwind v4 tokens, Lucide, router, ESLint/Prettier, Vitest
- [x] Phase 1: responsive UI — shell, bottom nav (mobile) / pill nav (desktop), all screens; verified 360/390/430px + desktop
- [x] Phase 2: IndexedDB and CRUD — Dexie schema v1, task occurrences, unique habit entries, empty/loading/error states
- [x] Phase 3: offline PWA — injectManifest service worker, manifest + icons, update prompt, offline indicator
- [x] Phase 4: export/import and folder backup — validated JSON import (dry-run, merge/replace, atomic), daily folder snapshots with retention
- [~] Phase 5: polish and deployment — dark mode, onboarding, sample-data reset, Vercel config done; full a11y audit pending

### Direction update (owner feedback, Nov 2026)

- **One phone, self-first, with family tracking.** Family members (spouse / child / parent / other) are local profiles on the same phone (no sharing/sync). The Family tab is always visible and offers role-based ideas that open prefilled editors. "For" pickers appear once a member exists; Today shows only your items.
- **One manager, many people (Nov 2026):** the phone's owner looks after everyone. A people bar (Everyone · Me · members · ＋) on every tab switches the view; Everyone is the global dashboard (list grouped by person). When adding, pick any number of people or nobody (nobody = shows under Everyone). To-dos/events store `profileIds[]` (schema v2, migrated from `profileId`); a habit belongs to one person, so picking several creates one habit each. Each person (you included) has Important dates (birthday, anniversary, other) with countdown/age. Emoji picker: everyday groups + type-your-own (remembered).
- **Mobile only, minimal navigation:** 4 tabs (Today · To-dos · Routines · Family). Settings is one short page behind the avatar. Prefer one page with sections over sub-tabs. Keep padding tight.
- **Connected reminders:** habits, to-dos and events carry their own reminders (`Reminder.link`). They only fire when the item is due and not done; Done on the reminder completes the item; deleting the item deletes its reminder.
- **Predefined content must suit anyone.** No niche presets (e.g. footwear, kids, work-only).
- **No health advice.** No guided exercise, yoga or breathing content. Health items are neutral habits, never pre-ticked.
- **No sample data.** A 30-second auto-playing tour shows examples without saving anything.
- **Local-storage app:** loads from the web; user data stays on the device. Today nudges toward backups and installing.
- **Deploy only from `main`** (Vercel `ignoreCommand`).
- **Always-on reminders (optional):** `push/` is a free Cloudflare Worker (cron every minute + D1) sending standard Web Push. It stores only push endpoints and wake-up minutes; the service worker builds the notification from local data. Enabled when `VITE_PUSH_URL` + `VITE_PUSH_PUBLIC_KEY` are set.
- **Family copy in Google Sheets (built, no server):** optional. Sign in with Google from the phone (scope `drive.file`: only files DayNest creates), data synced to a "DayNest family (encrypted)" Sheet in the user's Drive. Every record is encrypted on the phone (AES-GCM, key from a 20-character family key code via PBKDF2; row ids are HMACs), so Google sees only gibberish. Newest edit wins per record; deletions sync via tombstones (schema v3). Per-phone things (reminder fire state, theme, push, folder) never sync. New phone: "I have a family copy in Google" on the welcome screen + key code. Enabled when `VITE_GOOGLE_CLIENT_ID` is set (Vercel env; DayNest has its own Google Cloud project, published/External, branding "DayNest", only the non-sensitive `drive.file` scope; Sheets, Drive and Picker APIs enabled; origin + redirect `https://daynestapp.vercel.app`; privacy/terms pages at /privacy.html and /terms.html). Sheet = raw entries, never columns per field: `key | updatedAt | deleted | encrypted JSON`; each entry carries the data version (`s` = SCHEMA_VERSION) it was written with.
- **Snooze:** reminder cards offer 10 min · 30 min · 1 h · Time… (next occurrence of that time); push schedule is re-synced. The phone notification's own button stays "Snooze 10 min"; tapping the notification opens the card. Settings → More → Restart app (checks for an update, reloads).
- **Start over:** Settings → More → Start over erases this phone completely (data, settings, Google link and sign-in, pending invite, selected person; keeps theme). Google Drive is never touched.
- **Two modes (Nov 2026):** first screen = 📱 Phone mode (no sign-in) or ☁️ Google mode (sign in → existing family copy opens with the key code, else setup then a new key code). Settings → Mode switch (Phone | Google); switching to Phone only pauses (link + key code kept), back to Google resumes instantly. Key code recovery: "Save to passwords" (browser password manager; autofilled on a new phone), or Show on any linked phone. Settings = profile, Mode, then 4 rows (Look & sound, Phone-free nights, Backup file, More) that open sheets. Short icon points instead of sentences.
- **Long Google sign-in (Nov 2026):** `api/google-token.ts` is a tiny stateless Vercel Edge function (the only server code on Vercel) holding `GOOGLE_CLIENT_SECRET` (Vercel env, not VITE_, Sensitive). With it set, the first sign-in on any phone is one trip to Google's page (code + PKCE, `access_type=offline`, `prompt=consent`); the function swaps the code for a refresh token kept on the phone (`daynest.grefresh`) and renews the hour token silently (POST `{refreshToken}`). A revoked sign-in is forgotten and the Sync pill asks for one tap. Sign-out/Start over revoke it. Without the secret (`GET /api/google-token` → `enabled:false`) the old 1-hour flow below is used. Referrer-Policy must stay `strict-origin-when-cross-origin` (never `no-referrer`): Google's Picker checks the website-restricted API key against the referrer ("API developer key is invalid" otherwise), Google sign-in needs it too, and `no-referrer` makes POSTs send `Origin: null`. Files in `api/` all become functions: keep tests elsewhere (`src/lib/cloud/longSignIn.test.ts`). Joining a family always picks the Google account again (`getToken(..., fresh)`: drops this phone's old sign-in, no login_hint, `prompt=select_account`), so a phone that held someone else's sign-in never joins as them. The resume action after Google's page is kept 5 min in localStorage (`daynest.resume`) so a reload still carries on. Settings → More shows a private "Google sign-in log" (`daynest.gtrace`, steps only, no emails/tokens) for screenshots.
- **Google sign-in (without the long sign-in):** popup on Android/desktop (Google's script preloaded; the token request is the first thing in the tap handler so the popup isn't blocked; a blocked popup falls back to redirect). iPhone/iPad always use a full-page redirect (the popup proved unreliable on iOS, in tabs and in the Home Screen app) (implicit token in the URL fragment, state-checked, removed from the address at start-up in `main.tsx`), then the flow resumes on its own. Needs `https://daynestapp.vercel.app/` as an authorized redirect URI on the client. The Google account used is remembered on the phone (`daynest.gaccount`, read via Drive `about` with the existing scope) and sent as `login_hint`, so a later sign-in goes straight through or at least pre-fills the email (iPhone Home Screen apps keep their own Google sign-in, separate from Safari).
- **Never stuck on the launch screen (Nov 2026):** `StartupGate` (`src/components/layout/`) opens the database before the app mounts (`src/db/open.ts`). Cold-launched Home Screen apps can hang in IndexedDB open (WebKit) or wait on another connection, so it quietly re-opens once after 2.5 s and after 5 s shows "Still opening…" with Try again / Reload (open errors are shown, not just logged). Network calls a lock depends on (Google token function, Sheets API, `serviceWorker.ready`) have time limits (`src/lib/timeout.ts`). The service worker keeps Dexie's default close-on-`versionchange`; never return `false` from a `versionchange` listener.
- **Look (Nov 2026):** Plus Jakarta Sans (self-hosted via @fontsource, offline) with softer weights (bold 660, semibold 580). App menus and controls use Google Material icons (`react-icons/md`, outlined; filled for the active tab), all exported from `src/components/icons.ts`; Lucide stays for small glyphs (chevrons, check, close). Emojis only for people's own content (habit icons, avatars) and friendly message cards.
- **Changing the data model (every time):** bump `SCHEMA_VERSION`, add a Dexie `version(n)` block, and add the same step to `upgradeRecord()` in `src/db/db.ts`. That one function upgrades old backups and old Sheet entries when read. A phone on an older app never imports or overwrites entries written by a newer version (it asks to update). Only a change to the Sheet's own layout (tabs/columns) bumps `SHEET_FORMAT`; avoid that. **Family sharing (built, ON; `VITE_FAMILY_SHARING=off` hides it):** One family per phone for now: joining a different family replaces this phone's family (never merges). **Later: one person in several families** (e.g. own family + parents'): give each family its own local database (`new DayNestDB('daynest-<family>')`, already supported) and its own cloud link/key/me settings, plus a family switcher in the header; sync, invite and join already work per Sheet, so they only need the active family's DB. owner → Settings → Family sharing → Invite: pick the person + their own Google email → Drive share (writer) + invite link/QR `/join#v=1&f=<file>&k=<key>&p=<profile>&n=<owner>` (after `#`, never sent to a server; useless without the Drive share). Joiner: link opens the join sheet (welcome screen or in-app), signs in with their own Google, picks the file once in Google Picker (required by `drive.file`; Google remembers it per account, so join first tries to open the file directly and only shows the Picker if needed; iPhone Safari blocks the Picker's third-party cookies, so the app suggests doing that one step on a computer), phone gets its own "Me" (`meProfileId`, per phone) and rings "Mine + shared" reminders (`ringFor`). Remove = stop sharing. Simplest path: Family → person → Invite (email remembered on the profile) → QR. After any restore/join with several people, the phone asks once "Who are you?" (`askWhoAmI`); an invite pre-answers it. Google's ~1 h token is kept in localStorage until it expires (so reopening stays connected); after that the header shows an amber "Sync" pill (one tap), never an error; syncs on reopen/online. If the linked Sheet becomes unreachable (e.g. DayNest moved to a new Google Cloud project: OAuth clients can't move between projects, and `drive.file` access is per project), Settings → Mode offers "New copy from this phone" (new Sheet + key code from local data); family members then re-join with a new invite. Syncs on a phone run one at a time. Enabled when `VITE_GOOGLE_API_KEY` + `VITE_GOOGLE_APP_ID` (project number) are set. Both set in Vercel (Nov 2026); Picker API enabled; redirect URI `https://daynestapp.vercel.app/` added for iPhone sign-in.

- **Simpler adding + nothing missed (Dec 2026):** the + sheet switches To-do | Routine. A routine has When = Anytime / At / Between (habit `startTime`/`endTime`, schema v4) and an optional alert (at its start; anytime routines keep up to 3 alert times); lists are in time-of-day order. To-dos repeat monthly every N months (`{type:'monthly', every}`; 2, 3, 12 = yearly) for bills and renewals. The Reminders tab folds alerts that belong to routines/to-dos (each shows its bell on the item). Alerts: one missed earlier today (phone off, no push) shows quietly as a card on opening if still not done; ⭐ important items ring once more after 1 h unless ticked (auto snooze, push re-synced); more than 3 in one minute = 2 cards + a "N more" card. A replace import records deletions (tombstones) so the family copy drops old entries too, keeps per-phone settings, and a missing "Me" asks "Who are you?". Personal plans for the owner are built as backup files outside the repo (never commit family data). Setup is 3 screens (You → Family → Done) and creates nothing; people add their own with ＋. Family sharing sheet = who has access + Remove; invites only from Family → person → Invite; a joined phone rings its own + shared alerts automatically (no switch). The Google sign-in log shows only when the last sign-in didn't finish.

**Deployment target:** Public GitHub repository + Vercel free tier (deploys from `main` only). Static assets plus one stateless token function (`api/google-token.ts`); no secrets or personal data in the repository.
