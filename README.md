# CodeNova project hub

Kevin's dashboard of every CodeNova project, and the client portal where each client follows their own project.
Next.js on a Cloudflare Worker (`hub.codenovaone.com`), with Supabase for the database, logins and files.

The same screens serve both: row-level security in Postgres decides what each login sees. Kevin (listed in
`admins`) sees everything and gets the editing controls. A client sees only projects of the client their email or
phone is listed under in `contacts`.

## Set up Supabase (hosted for now, self-hosted later)

1. Create a project on supabase.com. Copy the URL, publishable key and secret key into `.env.local` (see `.env.example`).
2. Apply the schema and starting data: paste every file in `supabase/migrations/` in name order, then
   `supabase/seed.sql`, into the SQL editor. Or use `npx supabase link` then `npx supabase db push --remote`.
3. **Auth > Emails > SMTP:** add a real sender (Amazon SES, as on Minada). Supabase's built-in sender only mails
   the project's own team and only a few emails an hour.
4. **Auth > Emails > Templates:** login is by 6-digit code, so both emails carry `{{ .Token }}` instead of a link.
   Paste `supabase/templates/login-code.html` into **Magic Link** (subject "Your CodeNova login code") and
   `supabase/templates/welcome-code.html` into **Confirm signup** (subject "Welcome to the CodeNova project hub"):
   Supabase sends the second one the first time a new client logs in, including straight after "Give access".
5. **Auth > URL Configuration:** Site URL `https://hub.codenovaone.com` (the emails' "Open the hub" button uses it).

Add a client's people in `contacts` before they can log in. Unknown emails get the same "we've emailed a code"
reply but no email, so nobody can find out who your clients are. Each code allows 5 guesses within the hour, and
each email gets at most 10 guesses an hour and 20 a day however many codes it asks for (`login_codes` and
`login_guess_caps` migrations), because Supabase's own limits count per IP address and every guess reaches it from
the hub's Worker. `npm run client-link -- <email>` still prints a one-time link to see the hub as a client.

## Run

```
npm install
npm run dev        # http://localhost:3000
npm run test:db    # checks the access rules on a throwaway Postgres
```

## Deploy

`npm run deploy` builds with OpenNext, strips server secrets out of the build (`scripts/strip-secrets.mjs`: OpenNext
would otherwise copy `.env`, secret key included, into the Worker's code) and deploys the `project-hub` Worker to
`hub.codenovaone.com`. `.env.production` sets the live `NEXT_PUBLIC_SITE_URL`; the Supabase URL and publishable key
come from `.env`. The secret key is a Worker secret, set once: `npx wrangler secret put SUPABASE_SECRET_KEY`.

Not connected to Workers Builds yet. If it is later: build command
`npx opennextjs-cloudflare build && node scripts/strip-secrets.mjs`, deploy command `npx wrangler deploy`, and
`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` as **build** variables (Next bakes them in).

## Screens

| Route | Kevin | Client |
|---|---|---|
| `/login`, `/login/code` | Email screen, then a screen with only the 6-digit code. "I already have a code" skips sending (for the welcome email) | Same |
| `/` | Studio dashboard: every project as a stage-coloured card, search, stage filters, latest updates | Sent straight to their project (or picks one, if they have several) |
| `/due` | Schedule: every open task and unpaid payment across projects, late first | – |
| `/pay` | Pay details: how clients pay in KES, USD and EUR (lines with copy buttons, an optional payment link) | – |
| `/p/[id]` | Overview: completion, stage, value, paid, what the client is waiting on, payments to confirm, unanswered message | "Your turn" first: approve or ask for changes, send files, say it's done, pay; then stage, next step, updates |
| `/p/[id]/tasks` | Timeline, add (with what's needed from the client), finish, reopen, send back for review, remove | Timeline, with the same buttons on their tasks |
| `/p/[id]/messages` | One thread per project with the client | The same thread |
| `/p/[id]/files` | Agreements and invoices (upload, delete), client files, which task a file was sent for | Agreements, and their own uploads (25 MB, no programs) |
| `/p/[id]/payments` | Schedule, mark paid (prefilled with the client's reference), not received, add, delete | Schedule, Pay (how to pay, then "I've paid" with the reference) |
| `/p/[id]/payments/history` | Payment history | Payment history |
| `/p/[id]/settings` | Stage, details, private note, client logins | – |

Forms open in native popovers (a bottom sheet on phones), so they work before JavaScript loads.

## Trust

- **History** (`activity` table): database triggers write a line for every change to stage, next step, tasks,
  payments, documents and uploads, with who did it. Nobody can add, edit or delete history through the API, not
  even Kevin; only the SQL editor can. Private notes and logins are never logged.
- **Access**: row-level security decides every read and write. A client sees only their own client's projects
  and their own contact row. Clients can upload files but not delete them. Their other actions (answer a task,
  say they've paid) go through two database functions, `answer_task` and `say_paid`, that check the project is
  theirs and change only those fields. Messages are stamped with the sender by the database and can't be edited
  or deleted.
- **Money**: each project has a currency (KES, USD or EUR); amounts are whole units of it. A client saying they
  paid never marks a payment paid; Kevin does that once the money is in.
- **Files**: a private bucket. `/f/...` hands out a signed link that works for one minute.
- **Headers** (`next.config.ts`): no framing by other sites, HTTPS only, no referrer leaks, camera, mic,
  location and payments turned off.

Tests: `npm test` (progress maths, form parsing) and `npm run test:db` (access rules and history).

## Not built yet

WhatsApp login code. Email or WhatsApp alerts when something changes, for Kevin and for the client (needs the SMTP
sender decided first); until then Kevin sees "Needs you" on the dashboard and a dot on Messages.
