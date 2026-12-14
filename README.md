# Opportunity Atlas

A personal opportunity tracker for scholarships, grants, conferences, seminars and jobs. It collects openings from public sources, scores each one against your profile, and keeps your applications, documents, drafts and reminders in one place.

It started as a Manus project. This version runs on its own, on free tiers, and is built to start with a small invited group and open to the public later.

## What's in it

- **Discovery feed:** openings from built-in sources (scholarship and job boards, FindAPhD, EURAXESS, Opportunities for Africans and more) plus any public RSS feed or page a member adds.
- **Matching:** each opening is scored for suitability, urgency and effort against your CV-based profile, with a plain-language reason. AI scoring is used when an AI key is set; keyword scoring otherwise.
- **Application board:** New, Shortlisted, Preparing, Applied, Under Review, Won/Rejected, with deadlines, a 4-week deadline calendar, document checklists and follow-up reminders.
- **Tracker import:** bring in an existing spreadsheet tracker as CSV (columns like Opportunity, Deadline, Category, Status, Link).
- **Document vault:** CVs, transcripts, certificates and essays with versions and expiry dates. Only the owner can open their files.
- **Drafting assistant:** cover letters, motivation letters, statements of purpose and inquiry emails, saved as editable drafts.
- **Notifications and digests:** new strong matches and upcoming deadlines.
- **Members and invites:** Google sign-in, an invite list, access requests to approve, and review of sources members want to share.
- **Safety:** per-user and per-IP rate limits, private items visible only to their owner, and a fetcher that refuses private-network addresses.

## Run it on your computer

Needs Node 22, pnpm and a MySQL-compatible database.

```bash
pnpm install
cp .env.example .env   # then set DATABASE_URL, JWT_SECRET and CRON_SECRET
# For local work without Google, set AUTH_MODE=dev and VITE_AUTH_MODE=dev
pnpm db:migrate
pnpm dev
```

Tests and type checks: `pnpm test` and `pnpm check`.

## Put it online (free tiers)

You need four free accounts. Each step says what to copy into the site's settings.

1. **Database: TiDB Cloud Serverless.** Create a cluster and a database called `opportunity_tracker`. Copy the MySQL connection string into `DATABASE_URL` and add `?ssl=true` at the end.
2. **Google sign-in: Google Cloud Console.** Create an OAuth client of type "Web application". Add the authorised redirect URI `https://YOUR-SITE/api/auth/google/callback`. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. While the consent screen is in "Testing", add each friend's Gmail as a test user, or publish the consent screen (only basic email and profile scopes are used).
3. **File storage: Cloudflare R2.** Create a bucket and an API token with read and write access to it. Fill in the `S3_*` settings. Without this, document uploads are turned off.
4. **AI (optional): Google AI Studio.** Create a Gemini API key and set `LLM_API_URL`, `LLM_API_KEY` and `LLM_MODEL` as in `.env.example`.
5. **Hosting: Render.** Create a new Blueprint from this repository; `render.yaml` sets up one free web service. Fill in the settings marked as secret, set `APP_URL` to the address Render gives you, and set `OWNER_EMAIL` to your own Google address.
6. **Scheduled refresh: GitHub Actions.** In the repository's Settings > Secrets and variables > Actions, add `APP_URL` and `CRON_SECRET` (same value as on Render). The workflow in `.github/workflows/source-refresh.yml` refreshes sources every two hours.

Render's free service sleeps after 15 minutes without visitors, so the first visit after a quiet spell takes about a minute. The scheduled refresh wakes it first.

## Invite-only now, open later

- `REGISTRATION_MODE=invite` (default): the owner, anyone in `ALLOWED_EMAILS`, and anyone invited on the **Members** page can join. Everyone else who signs in is recorded as an access request for the owner to approve.
- `REGISTRATION_MODE=open`: anyone with a verified Google account can join. Before switching, publish the Google consent screen, keep a privacy page you're happy with, and consider a paid database tier.

## Growing past friends

- The rate limiter keeps counts in memory, which is fine for one server. With several servers, move it to Redis (Upstash has a free tier).
- Source refresh runs inside the web server. With many sources, move it to a separate worker.
- Watch the free quotas: TiDB request units, Gemini requests per day and R2 storage. `AI_SCORES_PER_REFRESH` caps AI use per refresh.
