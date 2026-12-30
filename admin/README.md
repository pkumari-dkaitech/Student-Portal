# DKAI Student Admin

Admin dashboard for the DKAI student portal — sample data UI matching the product mockups.

## Run locally

```bash
npm install
npm run dev
```

Open the URL shown in the terminal (default `http://localhost:5173`).

## Pages

- **Dashboard** — centralized approval queues (proofread checklists per student portal area), portal→admin map, and filtered updates feed
- **Approvals** — dedicated workspace: pick a queue, complete checklist, approve
- **Students** — verification and student list (register fields + proofread sidebar)
- **Communities** — join requests, rooms, and study groups
- **Moderation** — report queue, portal reason reference, proofread before action
- **Content** — cases, decks, anatomy errors, research reports
- **AI Monitoring** — usage by portal path, costs, flagged answers
- **Announcements** — compose with publish checklist and history
- **Analytics** — engagement and college breakdown
- **Audit Log** — admin activity (read only)
- **Settings** — team, features, and policies

This is a front-end prototype with static sample data; wire it to your API when ready.