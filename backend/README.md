# AATHLYTX API — FastAPI + MySQL

The backend for the Next.js app in the parent folder: members and plan history, plans and offers, billing, trainers, equipment and service, expenses and finance, notifications and global search. Biometric terminal support is built in but hidden in the app for now.

Step-by-step setup for the whole project is in the [main README](../README.md).

## Run it

```bash
cd backend
docker compose up -d                       # MySQL 8.4 on :3306 (or use your own server)
cp .env.example .env                       # defaults already point at the compose DB
uv sync
uv run alembic upgrade head                # create the schema
uv run python -m app.cli seed              # demo gym: 1,240 members, 12 months of history (dev only)
uv run uvicorn app.main:app --reload --port 8000
```

In production run **one** process (`uvicorn app.main:app --host 0.0.0.0 --port 8000`) with `ENABLE_SCHEDULER=true`: the API and the scheduled jobs then share one process of about 90 MB. Why that is enough for one gym, and what to change as it grows, is in [DESIGN.md](DESIGN.md).

- API docs: http://localhost:8000/docs
- Demo logins: `owner@example.com`, `manager@example.com`, `desk@example.com`, all with the password `ChangeMe123!`.

For a real gym, skip `seed` and create the first account with `uv run python -m app.cli create-owner --email you@yourgym.in`.

Tests use SQLite and need no MySQL server: `uv run pytest`.

## How memberships work

| Concept | Rule |
| --- | --- |
| **Subscription** | One paid period (`start_date` → `end_date`, both inclusive). A renewal adds a new row and history is never overwritten. If no start date is given, a renewal starts the day after the current period ends. Overlapping periods are rejected with 409. |
| **Status** | Worked out on every read, never stored. `frozen` if a freeze covers today; otherwise `expired`, `expiring` (≤ `EXPIRING_DAYS`) or `active`, based on the latest non-cancelled `end_date`; `none` if the member has never had a plan. SQL (`status_expr`) and Python (`status_for`) use the same rule, and a test checks they agree for every member. |
| **Read cache** | `members.expires_on` (latest live `end_date`) and `members.last_visit_at` are indexed copies, so lists filter and sort without scanning history. Every subscription and freeze change updates `expires_on`, and every gate entry updates `last_visit_at`. The daily job re-derives both from the source tables. |
| **Freeze** | Adds the frozen days to the current period and moves later periods back by the same amount. Ending a freeze early returns the unused days. |
| **Gate** | Every punch (ADMS, webhook or test) goes through `services/floor.ingest`. Members who are expired, frozen, cancelled or not yet started are held, and the denied punch is logged. Repeated punches are ignored, and back-filled logs don't change who is inside. |
| **Money** | `DECIMAL(12,2)` throughout. Prices include GST. Every payment, service ticket and received PO writes to `transactions`; the finance P&L is a `GROUP BY` over that table. |
| **Invoices** | Stored as `open`, `paid` or `void`. `due` vs `overdue` comes from `due_on`. Part payments are supported. |
| **Photos** | Stored as a BLOB (`MEDIUMBLOB` on MySQL) in `member_photos`, a separate table so member lists never load image bytes. Only JPEG, PNG or WebP are accepted, checked against the file's own bytes; the maximum size is `PHOTO_MAX_BYTES`. Responses carry `hasPhoto` and a versioned `photoUrl`. |

## API map (`/api/v1`)

| Area | Endpoints |
| --- | --- |
| Auth | `POST /auth/login` → bearer JWT · `GET /auth/me` · `POST /auth/password` · `GET/POST/PATCH /staff` (owner) |
| Plans | `GET /plans` · `POST/PATCH /plans` (owner) |
| Members | `GET /members?filter=all\|inside\|risk\|expiring\|expired\|frozen\|active\|dues&q=&page=&size=` · `GET /members/stats` · `POST /members` · `POST /members/with-photo` (multipart: `data` JSON + `photo`) · `GET/PATCH /members/{id}` · `POST /members/{id}/cancel\|reactivate` |
| Photos | `PUT /members/{id}/photo` (multipart `photo`) · `GET /members/{id}/photo` (image bytes, ETag/304) · `DELETE /members/{id}/photo` |
| Subscriptions | `POST /members/{id}/subscriptions` (new or renewal, optional `payment`) · `GET /members/{id}/subscriptions` · `POST /subscriptions/{id}/cancel` · `GET /subscriptions/expiring?days=10` · `POST /members/{id}/freezes` · `POST /members/{id}/freezes/{fid}/end` |
| Billing | `GET /invoices?status=open\|due\|overdue\|paid\|void\|all` · `POST /invoices` (PT, retail…) · `POST /invoices/{id}/payments` (no amount = pay in full) · `POST /invoices/{id}/void` · `POST /invoices/remind` · `POST /members/nudge` · `GET /reminders` |
| Finance | `GET /finance/summary` · `GET /finance/monthly` · `GET /transactions` · `POST /expenses` |
| Trainers | `GET/POST/PATCH /trainers` · `GET /sessions?on=YYYY-MM-DD` · `POST /sessions` (clash check) · `POST /sessions/{id}/cancel` |
| Equipment | `GET/POST/PATCH /equipment` (with health and 14-day risk) · `POST /equipment/{id}/meter` · `GET/POST /faults` · `GET/POST /tickets` · `PATCH /tickets/{id}` · `POST /tickets/auto-schedule` |
| Procurement | `GET/POST/PATCH /vendors` · `GET/POST/PATCH /inventory` · `POST /inventory/{id}/adjust` · `GET/POST /purchase-orders` · `PATCH /purchase-orders/{id}` · `POST /purchase-orders/auto-draft` |
| Floor | `GET /live` (same shape as the frontend's `LiveSnapshot`) · `GET /live/stream` (SSE) · `GET /attendance` · `GET/POST/PATCH/DELETE /devices` · `POST /devices/test-punch` |
| Biometric in | `POST /biometric/events` (HMAC `x-aathlytx-signature`) · `GET/POST /iclock/cdata`, `GET /iclock/getrequest` (at the **host root**, ZKTeco/eSSL ADMS) |
| Dashboard | `GET /dashboard/today` · `GET /activity` · `GET /gym` |

**Pagination.** Lists that grow take one of two forms:

- `?page=&size=` returns `{items, total, page, size, hasMore}`. Used by members, renewals (`/subscriptions/expiring`), invoices, faults, tickets and purchase orders.
- `?cursor=&size=` returns `{items, nextCursor, size}`, newest first. Pass `nextCursor` back as `cursor` for the next page; `null` means there are no more. Used by the logs that only grow: `/attendance`, `/transactions`, `/activity` and `/reminders`. Cursor pages are an index seek, so a deep page costs the same as the first.

`size` is capped at 200. Catalogue-sized lists return everything: staff, plans, trainers, vendors, equipment, inventory and devices. `/sessions` is bounded by its date range (at most 31 days).

Naming conventions: JSON bodies and responses use camelCase to match `lib/types.ts`; snake_case is also accepted in request bodies. Query parameters are snake_case (`member_id`, `open_only`).

Roles, lowest to highest: `trainer` < `frontdesk` < `manager` < `owner`. Trainers can read data and report faults. Front desk handles members, sales and payments. Managers also handle equipment, service, procurement, devices and finance. Owners also manage plans and staff.

## Jobs

With `ENABLE_SCHEDULER=true` the jobs run inside the API process on a small asyncio loop (no scheduler library). You can also run them separately with `uv run python -m app.cli scheduler`. If you run several API workers on MySQL, a named lock (`GET_LOCK`) lets only one process run each job; the jobs are also idempotent, so a second run does no harm.

- **00:05 daily:** re-derive the member read cache, recompute churn scores, then queue renewal reminders (T-7, T-3 and on the expiry day), win-back messages and dues reminders. This is safe to run more than once.
- **Every 5 minutes:** check out anyone still inside after `MAX_STAY_HOURS`, then send queued messages through `REMINDER_SENDER`.

Reminders go into the `reminders` outbox table. No WhatsApp or SMS provider is connected yet: with `REMINDER_SENDER=none` they stay queued, and with `log` they're written to the log and marked as sent.

## Layout

```
app/
  main.py         app, CORS, error handlers, routers
  config.py       settings (env / .env)
  models/         SQLAlchemy models = the MySQL schema
  schemas/        request/response models (camelCase)
  services/       business rules: membership, billing, floor, assets, insights, reminders, photos
  routers/        HTTP endpoints
  pagination.py   page/size and keyset-cursor helpers
  jobs.py, cli.py scheduler loop and management commands
  seed.py         demo data (port of lib/data/seed.ts)
alembic/          migrations — `alembic upgrade head --sql` prints the MySQL DDL
tests/            pytest suite (SQLite)
```

## Notes for production

- Set `ENVIRONMENT=production`, a long random `JWT_SECRET` and `BIOMETRIC_WEBHOOK_SECRET`. The app refuses to start with the development JWT secret, and the webhook rejects every request until a secret is set.
- All `DATETIME` columns store UTC; membership dates are local `DATE`s in `TIME_ZONE`.
- Terminals send to `/iclock/*` at the host root, so expose that path on the API host. Set `ADMS_AUTO_REGISTER=false` to accept only terminals you've registered.
- `/docs` and `/openapi.json` are turned off when `ENVIRONMENT=production` (set `API_DOCS=true` to keep them).
- Responses over 1 KB are gzipped (member pages shrink from about 20 KB to 3 KB). SSE and images are not compressed.
- Photos and `/live/stream` need the bearer token. A browser `<img>` or `EventSource` can't add that header, so serve them through the Next.js server (a route handler that adds the token from the session cookie).
