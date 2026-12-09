# Man of Steel — Gym Management (runs on AATHLYTX)

A gym management app for **Man of Steel, Coimbatore**. It covers members and their plans, trainers and their clients, equipment servicing, plans and offers, finance, and notifications, in one place.

- **Frontend:** Next.js 16 (App Router), React 19, Tailwind CSS v4, shadcn/ui, Recharts
- **Backend:** FastAPI, SQLAlchemy 2, Alembic, MySQL 8 (SQLite also works for a quick local try)

---

## Contents

1. [What's inside](#1-whats-inside)
2. [How it fits together](#2-how-it-fits-together)
3. [Before you start](#3-before-you-start)
4. [Run it locally, step by step](#4-run-it-locally-step-by-step)
5. [Log in](#5-log-in)
6. [Everyday use](#6-everyday-use)
7. [Project structure](#7-project-structure)
8. [Configuration](#8-configuration)
9. [Useful commands](#9-useful-commands)
10. [Updating after a `git pull`](#10-updating-after-a-git-pull)
11. [Troubleshooting](#11-troubleshooting)
12. [Going live (production)](#12-going-live-production)

---

## 1. What's inside

| Area | Page | What you can do |
| --- | --- | --- |
| **Overview** | Dashboard | Key numbers, money in vs out (6 months), members by plan, what needs attention, renewals due, machines due for service, trainers, recent payments |
| | Notifications | Service due, plans ending, unpaid dues and offers ending. Opening one marks it read. Handled items clear on their own |
| **People** | Members | Search, filter (Active / Renewals due / Expired), 10 per page, **Add member** with photo, trainer and first plan |
| | Member page | Details, photo, current plan, **full plan history** with payment status, **Add plan** (new or renewal) |
| | Trainers | List with specialties and client counts, **Add trainer** with photo |
| | Trainer page | Details and their clients; add or move clients under a trainer |
| **Equipment** | Equipment | All machines with their next service date, **Service** form (amount, vendor, next date), **Add equipment** |
| | Service history | Every service done: when, by whom, what it cost |
| **Accounts** | Plans & offers | Prices for each plan, time-limited **offers**, take a plan off sale |
| | Finance | Money in / out / profit for **1, 3, 6, 12 months or custom dates**, charts, dues to collect, payments list, **Add expense** |

The topbar has a **global search** (⌘K / Ctrl+K) across members, trainers, equipment, plans and invoices, and a **notification bell**. Light and dark themes are both supported.

---

## 2. How it fits together

```
 Browser ──► Next.js app (port 3000) ──► FastAPI (port 8000) ──► MySQL (port 3306)
             pages, forms, login cookie     rules, money, photos      all data, photos as BLOBs
```

- The browser only talks to the Next.js app. Next.js calls the API on the server with the logged-in user's token.
- Photos are stored inside the database and reach the browser through the Next.js app, so the API never needs to be public.
- Daily jobs (notifications, renewal reminders, member status cache) run inside the API process, so there is nothing extra to run.

---

## 3. Before you start

Install these once:

| Tool | Version | Check with | Get it |
| --- | --- | --- | --- |
| Node.js | 20.9 or newer (24 LTS recommended) | `node -v` | https://nodejs.org |
| Python | 3.13 or newer | `python3 --version` | https://www.python.org |
| uv (Python package manager) | any recent | `uv --version` | `curl -LsSf https://astral.sh/uv/install.sh \| sh` |
| MySQL 8 | 8.0 or 8.4 | `mysql --version` | Docker (easiest) or https://dev.mysql.com/downloads |
| Git | any | `git --version` | https://git-scm.com |

> No MySQL yet? You can try the app with SQLite first. See [step 4.3, option C](#43-get-a-database-ready).

---

## 4. Run it locally, step by step

You will use **two terminal windows**: one for the API and one for the website.

### 4.1 Get the code

```bash
git clone https://github.com/1Goutham/1G-GymProduct.git
cd 1G-GymProduct
git checkout feature/man-of-steel-gym-erp   # the branch with this version
```

### 4.2 Install the backend's Python packages

```bash
cd backend
uv sync          # creates backend/.venv and installs everything from uv.lock
```

### 4.3 Get a database ready

Pick **one** option.

**Option A: MySQL in Docker (easiest)**

```bash
# still inside backend/
docker compose up -d        # MySQL 8.4 on port 3306, user/password aathlytx/aathlytx
```

Wait about 20 seconds for it to start, then go to 4.4. You don't need to change the connection settings; the defaults already point here.

**Option B: MySQL already installed on your computer**

Open the MySQL shell as an admin user (`mysql -u root -p`) and run:

```sql
CREATE DATABASE aathlytx CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'aathlytx'@'localhost' IDENTIFIED BY 'choose-a-password';
GRANT ALL PRIVILEGES ON aathlytx.* TO 'aathlytx'@'localhost';
FLUSH PRIVILEGES;
```

In step 4.4, set `DATABASE_URL` to use that password:

```
DATABASE_URL=mysql+pymysql://aathlytx:choose-a-password@127.0.0.1:3306/aathlytx?charset=utf8mb4
```

**Option C: SQLite (quick try, no MySQL needed)**

In step 4.4, set:

```
DATABASE_URL=sqlite:///./dev.db
```

This creates the file `backend/dev.db`. It's fine for trying the app on your own machine; use MySQL for the real gym.

### 4.4 Create the backend settings file

```bash
# inside backend/
cp .env.example .env
```

Open `backend/.env` and check:

- `DATABASE_URL`: matches the option you picked in 4.3.
- `JWT_SECRET`: any long random text. Generate one with `python3 -c "import secrets; print(secrets.token_urlsafe(48))"`.
- `GYM_NAME` / `GYM_BRANCH`: already `Man of Steel` / `Coimbatore`.

> `backend/.env` is in `.gitignore`. Never commit it.

### 4.5 Create the database tables

```bash
# inside backend/
uv run alembic upgrade head
```

This creates every table. Run it again after each `git pull`; it only applies new changes.

### 4.6 Add data: demo data **or** a clean start

**Demo data (to explore the app):**

```bash
uv run python -m app.cli seed
```

This adds 1,240 demo members, trainers, equipment and 12 months of payments, plus three logins (see [Log in](#5-log-in)).

**Clean start (for the real gym):**

```bash
uv run python -m app.cli sync-plans                              # the gym's plans and prices
uv run python -m app.cli create-owner --email you@yourgym.in --name "Your Name"
```

`create-owner` asks for a password. The plans come from `backend/app/plans.py` (Monthly ₹1,800, Quarterly ₹4,000, Half-Yearly ₹7,000, Annual ₹12,000, Personal training ₹8,000). You can change them later in **Plans & offers**.

### 4.7 Start the API (terminal 1)

```bash
# inside backend/
uv run uvicorn app.main:app --reload --port 8000
```

Leave it running. To check it, open http://localhost:8000/health (it should show `"ok":true`). The API reference is at http://localhost:8000/docs.

### 4.8 Set up and start the website (terminal 2)

Open a **new** terminal in the project's root folder (`1G-GymProduct`, not `backend`):

```bash
cp .env.example .env.local     # AATHLYTX_API_URL=http://127.0.0.1:8000 is already set
npm install
npm run dev
```

Open **http://localhost:3000**. You'll land on the login page.

### 4.9 Quick check that everything works

1. Log in, and the **Dashboard** loads with numbers and charts.
2. **Members → Add member**: add someone with a photo and a plan. They appear in the list.
3. Click that member: the **plan history** shows the plan you sold as *Paid*.
4. Type their name in the **search bar** at the top: they show up.
5. **Finance** shows the payment under *Payments*.

If all five work, you're set up.

---

## 5. Log in

**With demo data (step 4.6, demo):**

| Role | Email | Password | Can do |
| --- | --- | --- | --- |
| Owner | `owner@example.com` | `ChangeMe123!` | Everything, including plan prices and offers |
| Manager | `manager@example.com` | `ChangeMe123!` | Day-to-day running, finance, equipment |
| Front desk | `desk@example.com` | `ChangeMe123!` | Members, payments, check-ins |

**With a clean start:** use the email and password you gave `create-owner`.

> These demo passwords are public. Never use demo data on a server other people can reach.

---

## 6. Everyday use

| I want to… | Go to |
| --- | --- |
| Register a new member | **Members → Add member** (photo, phone, trainer, first plan, paid now or later) |
| Renew a member's plan | Open the member → **Add plan**. It starts the day after their current plan ends |
| See who needs renewing | **Dashboard → Renewals due**, or **Members → Renewals due** tab |
| Record a machine service | **Equipment → Service** on that machine (amount, vendor, next service date) |
| Run a festival offer | **Plans & offers → Edit → Run an offer** (offer price, name, end date) |
| Record rent, salaries, electricity… | **Finance → Add expense** |
| See this quarter's profit | **Finance → 3 months** (or Custom for exact dates) |
| Collect dues | **Finance → Dues & collections** |
| Find anything fast | Search bar at the top, or **⌘K / Ctrl+K** |

**Where the money numbers come from**
- **Money in:** plan payments (new members, renewals, dues collected).
- **Money out:** equipment services logged in Equipment, plus expenses added in Finance.

---

## 7. Project structure

```
1G-GymProduct/
├── app/                        Next.js pages (App Router)
│   ├── (erp)/                  Signed-in area: dashboard, members, trainers, equipment,
│   │                           service, plans, finance, notifications
│   │   └── _devices/           Biometric terminals: hidden for now (future plan)
│   ├── api/                    Photo relays (members/trainers) for <img> tags
│   ├── login/                  Login page
│   └── actions.ts              Server actions: every form posts here
├── components/
│   ├── shell/                  Sidebar, topbar, global search, notification bell
│   ├── modules/                Feature screens (tables, forms, dialogs)
│   ├── charts/                 Charts (Recharts via shadcn/ui)
│   └── ui/                     shadcn/ui building blocks
├── lib/
│   ├── api.ts                  Calls the FastAPI backend with the session token
│   ├── data.ts                 Typed loaders for every page
│   └── format.ts               ₹, dates, "2 days ago"
├── proxy.ts                    Sends logged-out visitors to /login
├── public/brand/               Man of Steel logo and emblem
└── backend/                    FastAPI + MySQL (see backend/README.md)
    ├── app/
    │   ├── routers/            HTTP endpoints (/api/v1/...)
    │   ├── services/           Business rules (memberships, billing, notifications…)
    │   ├── models/             Database tables
    │   ├── plans.py            The gym's plans and prices
    │   └── cli.py              seed · sync-plans · create-owner · daily
    ├── alembic/versions/       Database migrations
    └── tests/                  pytest (runs on SQLite)
```

---

## 8. Configuration

**Website: `.env.local` (root folder)**

| Setting | Default | Meaning |
| --- | --- | --- |
| `AATHLYTX_API_URL` | `http://127.0.0.1:8000` | Where the website finds the API |

**API: `backend/.env`** (all settings are listed in `backend/.env.example`)

| Setting | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | MySQL on 127.0.0.1:3306 | Database connection |
| `JWT_SECRET` | none (**set it**) | Signs login sessions; required in production |
| `ENVIRONMENT` | `development` | `production` turns on safety checks |
| `GYM_NAME`, `GYM_BRANCH` | Man of Steel, Coimbatore | Shown across the app |
| `TIME_ZONE` | `Asia/Kolkata` | All dates and "today" use this |
| `EXPIRING_DAYS` | `10` | When a member counts as "renewal due" |
| `INVOICE_DUE_DAYS` | `7` | Days to pay an invoice before it's overdue |
| `GST_RATE` | `0.18` | Prices include GST |
| `PHOTO_MAX_BYTES` | `2097152` (2 MB) | Largest photo accepted |
| `ENABLE_SCHEDULER` | `true` | Runs the daily jobs inside the API |

---

## 9. Useful commands

**Website (root folder)**

| Command | Does |
| --- | --- |
| `npm run dev` | Start for development on :3000 |
| `npm run build` | Production build (also catches type errors) |
| `npm start` | Run the production build |
| `npm run typecheck` | TypeScript check only |

**API (`backend/` folder)**

| Command | Does |
| --- | --- |
| `uv run uvicorn app.main:app --reload --port 8000` | Start the API for development |
| `uv run alembic upgrade head` | Apply database changes |
| `uv run python -m app.cli seed` | Load demo data (`--reset` wipes and reloads) |
| `uv run python -m app.cli sync-plans` | Load/refresh plans from `app/plans.py` |
| `uv run python -m app.cli create-owner --email …` | Create the first owner login |
| `uv run python -m app.cli daily` | Run the daily jobs now |
| `uv run pytest` | Run the tests (no MySQL needed) |

---

## 10. Updating after a `git pull`

```bash
git pull
cd backend && uv sync && uv run alembic upgrade head && cd ..
npm install
```

Then restart both terminals (API and `npm run dev`).

---

## 11. Troubleshooting

| Problem | Fix |
| --- | --- |
| Website shows an error or "API unreachable" | Is the API running (step 4.7)? Open http://localhost:8000/health. Check `AATHLYTX_API_URL` in `.env.local` |
| `Can't connect to MySQL server` | Start MySQL (`docker compose up -d` in `backend/`) and check `DATABASE_URL` in `backend/.env` |
| `Access denied for user 'aathlytx'` | The password in `DATABASE_URL` doesn't match the MySQL user from step 4.3 |
| `Table … doesn't exist` | Run `uv run alembic upgrade head` in `backend/` |
| Login says wrong password | With demo data the password is `ChangeMe123!`. With a clean start, run `create-owner` again with another email |
| `The database already has members` when seeding | Use `uv run python -m app.cli seed --reset` (**deletes all data**) |
| Port 3000 or 8000 is busy | `npm run dev -- -p 3001`, or `--port 8001` for the API (then update `AATHLYTX_API_URL`) |
| Photo won't upload | JPEG, PNG or WebP only, 2 MB max |
| Changed `.env` / `.env.local` but nothing changed | Restart that server; settings are read at start-up |

---

## 12. Going live (production)

1. Use MySQL (not SQLite) and take daily backups (`mysqldump aathlytx > backup.sql`).
2. In `backend/.env`: `ENVIRONMENT=production`, a long random `JWT_SECRET`, `CORS_ORIGINS` set to your website address.
3. Run the API as **one** process: `uv run uvicorn app.main:app --host 127.0.0.1 --port 8000` (keep it private; only the website talks to it).
4. Build and run the website: `npm run build && npm start`, behind HTTPS (e.g. Nginx or Caddy).
5. **Don't** load demo data. Use `sync-plans` and `create-owner` (step 4.6, clean start).

More on the backend design and limits: [`backend/README.md`](backend/README.md) and [`backend/DESIGN.md`](backend/DESIGN.md).

---

### Planned

- **Biometric entry** (face/fingerprint terminals such as ZKTeco/eSSL): the backend support exists; the screen is hidden until the gym is ready (`app/(erp)/_devices`).
