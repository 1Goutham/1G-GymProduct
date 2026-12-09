# AATHLYTX backend: design and sizing

This document explains why the backend is shaped as it is, how much load it is built for, and what to change as that grows. Goal: **the lightest setup that runs one gym reliably**: one API process, one MySQL, and no queue or cache servers.

## 1. Requirements

**Functional:** members and subscriptions (renew, freeze, cancel) with expiry tracking; member photos; invoices, part payments and a ledger; gate control from face/fingerprint terminals; a live floor view; trainers and sessions; equipment health and service tickets; stock and purchase orders; a finance P&L; renewal, dues and win-back reminders.

**Assumed load (one gym: Man of Steel, Coimbatore).** These figures are assumptions, not measurements of the real gym:

| Quantity | Assumed | Designed headroom |
| --- | --- | --- |
| Members | 1–5k | 50k |
| Punches per day | ~1k, peaking around 3 per minute | 100 per minute |
| Staff screens open | 2–6 (desk, manager, a floor TV) | 50 |
| API requests | under 1 per second | ~200 per second on one process |
| Data growth | ~400k punches a year, about 100 MB | — |

**Non-functional:** a gate decision in well under 100 ms; screens feel instant (under 50 ms server time); no data loss on money; runs on a 1 GB VPS next to MySQL; one person can operate it.

## 2. Shape

```
 Face / fingerprint terminals ─ ADMS push ─┐
 Third-party webhook (HMAC) ───────────────┤
                                           ▼
 Next.js (staff UI) ─ REST/SSE ─►  FastAPI process  (one uvicorn worker, about 90 MB)
                                 ├ routers → services (business rules) → SQLAlchemy
                                 ├ live-floor snapshot cache (2 s, shared by every screen)
                                 └ asyncio job loop: every 5 min (check-outs, outbox)
                                                     daily 00:05 (cache rebuild, churn, reminders)
                                           ▼
                                   MySQL 8.4 (InnoDB, 256 MB buffer pool)
                                   source of truth + reminders outbox table
```

Deliberately absent: Redis, Celery or RQ, a message broker, object storage, a separate scheduler service. Each would add a process to run, monitor and back up, for load this gym does not have. Section 6 says when each one starts to earn its place.

## 3. Deep dive

### Data model: source of truth plus two cached columns

Subscriptions are history rows (renewals chain through `renewed_from_id`), and attendance is an append-only event log. Membership status is never stored: it is derived from dates, so it can't go stale overnight.

Deriving it naively meant every member list, status count and reminder run aggregated *all* subscriptions and *all* punches. That was the single biggest cost: the member list took about 75 ms and worked harder as history grew. Two **indexed cached columns** on `members` fix it:

| Column | Equals | Updated by | Safety net |
| --- | --- | --- | --- |
| `expires_on` | `MAX(end_date)` over live subscriptions | `membership.sync_expiry` on sell, cancel and freeze | nightly `refresh_member_cache` |
| `last_visit_at` | latest verified entry punch | `floor.ingest` | nightly `refresh_member_cache` |

Status stays derived, now from `expires_on` and today's date. Tests check that the cache matches the source tables after every write path, and that the SQL and Python status rules agree.

### Loading data: lazy by default, explicit per query

- **Relationships are lazy.** No model loads related rows unless the query asks. Each list query names exactly what its serializer needs (`joinedload` for one-to-one, `selectinload` for collections), so the query count for a list doesn't depend on how many rows it returns. `test_list_endpoints_have_no_n_plus_one` enforces this.
- **Photo bytes are deferred.** The image is a deferred column in a separate table. Lists only read its `sha256` to build a versioned URL, the browser caches that URL forever (`immutable`), and a changed photo gets a new URL.
- **Page-scoped extras.** On the member list, visits in the last 30 days, balance due, current plan and photo are fetched only for the ids on the page (four small `IN (…)` queries), never for all members.

### Pagination

| Kind | Used for | Why |
| --- | --- | --- |
| `page`/`size` + `total` + `hasMore` | members, renewals, invoices, faults, tickets, POs | bounded, filterable tables; the UI shows "x of y" |
| keyset cursor on `(ts, id)` | attendance, ledger, activity, reminder outbox | they grow forever; `OFFSET n` reads and discards n rows, while a cursor is an index seek |
| none | staff, plans, trainers, vendors, equipment, inventory, devices | catalogue-sized (tens of rows) |

`size` is capped at 200 everywhere.

### Caching

- **Live floor:** one process-wide snapshot with a 2-second TTL behind a lock, so ten screens cost one database pass, not ten. A punch clears the cache immediately, so the gate view is never 2 s behind. SSE sends a frame only when the floor changed, otherwise a 15-second keep-alive comment.
- **HTTP:** gzip for responses over 1 KB (member page 20.6 KB → 2.8 KB; live snapshot 12.8 KB → 2.1 KB), plus ETags and immutable caching for photos.
- Nothing else is cached. Every other read is a few indexed queries, so a cache layer would add a way to go stale without saving any noticeable time.

### Jobs and messaging

An asyncio loop in the API lifespan replaces APScheduler. With several workers, a MySQL `GET_LOCK` lets only one process run each job, and every job is idempotent anyway: reminders carry a unique `dedupe_key`, and check-outs and cache refreshes are recomputations. Outgoing messages go into a `reminders` **outbox table** in the same transaction as the business change, and the 5-minute job sends them. That gives durable, retryable messaging without a broker.

### Errors

Domain errors map to 400, 404 or 409 with a readable `detail`. Integrity races (two desks registering the same phone number) become 409. Duplicate gate punches are ignored, and a back-filled punch can't change who is inside. The scheduler loop logs and survives a failed job.

## 4. Measured results

Measured on SQLite with the demo seed (1,240 members, 7.4k subscriptions, 32k punches), median of 7 runs, in-process. MySQL numbers will differ, but the query counts carry over.

| Endpoint | Before | After |
| --- | --- | --- |
| `GET /members?size=50` | 4 queries, ~75 ms (scanned all history) | 7 small queries, ~8 ms |
| `GET /members/stats` | aggregated all history | 7 queries, ~9 ms |
| `GET /dashboard/today` | 28 queries | 16 queries, ~23 ms |
| `GET /finance/summary` | 16 queries (one per month) | 5 queries, ~12 ms |
| `GET /live` with N screens | N snapshots every 2 s | 1 snapshot every 2 s, 1 query when cached |
| `GET /equipment/{id}` | computed health for every machine | 1 machine, ~2 ms |
| `GET /attendance` (page *k*) | `COUNT(*)` + `OFFSET` | 2 queries, constant in *k* |
| Gate punch | loaded the member's whole subscription and freeze history | 2 indexed lookups, ~3 ms |

**Footprint:**

- Runtime dependencies went from 46 packages / 78 MB to 35 packages / 64 MB. Removed: APScheduler and tzlocal, python-dateutil (replaced by a 4-line `add_months`), email-validator (replaced by a regex check), and uvloop, httptools, watchfiles and websockets (dropped from `uvicorn[standard]`).
- A running API process uses about 90 MB of RSS. Breakdown: Python 16, SQLAlchemy 32, FastAPI and Pydantic 15, models and routes 22, OpenAPI schema 7. The OpenAPI schema is not built in production.
- The connection pool is 5 + 5 overflow.
- MySQL runs with `performance_schema` off, a 256 MB buffer pool and 40 connections.

## 5. Trade-offs

| Decision | Gain | Cost / risk | Mitigation |
| --- | --- | --- | --- |
| Cached `expires_on` / `last_visit_at` | lists and counts no longer depend on history size | a write path that skips `sync_expiry` leaves the cache stale | every subscription write goes through `services/membership`; tests cover each write path; nightly rebuild |
| One process, in-process jobs and cache | ~90 MB total, nothing else to run | a restart drops SSE connections and the snapshot cache | the browser `EventSource` reconnects automatically; the cache refills in one pass |
| Keyset cursors for logs | constant-time deep pages | no "page 37 of 80" and no total count | those views are feeds (scroll older), not tables |
| Outbox table instead of a broker | atomic with the business write, nothing extra to run | up to a 5-minute send delay | fine for reminders; an urgent message can call the sender directly |
| Photos in MySQL | one backup covers everything; transactional | larger database, so backups and replicas grow | ~50 KB × 5k members = 250 MB; move to object storage past ~2 GB |
| Lazy relationships | no hidden joins or round-trips | a new list that forgets its loader becomes N+1 | the N+1 test; review each new list query |
| Regex email check | one fewer dependency | accepts some invalid addresses | email is optional contact info, not a login identity for members |

## 6. Revisit as it grows

| Trigger | Change |
| --- | --- |
| A second branch | add `branch_id` to members, devices, zones and the ledger, plus a per-branch snapshot cache key; still one process |
| More than about 20 screens, or more than 1 worker | move the snapshot cache and SSE fan-out to Redis pub/sub so workers share one snapshot |
| More than about 5M attendance rows | partition `attendance_events` by month, and roll old months up into a daily-visits table |
| Real WhatsApp/SMS volume or provider rate limits | a worker (RQ, or a Daemon) draining the same outbox; the table stays the source |
| Photos over ~2 GB, or a CDN needed | move to S3-compatible storage with signed URLs; keep `sha256` for cache-busting |
| Reporting queries slowing the desk | a MySQL read replica for `/finance/*` and exports |
| Running several API workers | already safe: jobs take `GET_LOCK`, and the snapshot cache becomes per worker (N passes per 2 s) |
