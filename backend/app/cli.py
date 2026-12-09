"""Management commands.

    uv run python -m app.cli create-owner --email you@gym.in --name "Your Name"
    uv run python -m app.cli seed [--reset] [--password ...]
    uv run python -m app.cli daily        # churn + reminders, once
    uv run python -m app.cli frequent     # stale check-outs + outbox, once
    uv run python -m app.cli scheduler    # run both on a schedule (one process)
"""

import argparse
import getpass
import json
import sys

from sqlalchemy import func, select

from app.config import settings
from app.db import SessionLocal


def create_owner(args) -> None:
    from app.models import StaffUser
    from app.models.enums import Role
    from app.security import hash_password

    password = args.password or getpass.getpass("Password (min 8 chars): ")
    if len(password) < 8:
        sys.exit("Password must be at least 8 characters")
    with SessionLocal.begin() as db:
        if db.scalar(select(StaffUser.id).where(func.lower(StaffUser.email) == args.email.lower())):
            sys.exit(f"{args.email} already exists")
        db.add(StaffUser(name=args.name, email=args.email.lower(), password_hash=hash_password(password), role=Role.owner))
    print(f"Owner {args.email} created")


def seed(args) -> None:
    from app import seed as seed_mod

    if settings.is_production:
        sys.exit("Refusing to seed demo data in production")
    with SessionLocal.begin() as db:
        if seed_mod.has_data(db):
            if not args.reset:
                sys.exit("The database already has members. Re-run with --reset to wipe it and reseed.")
            seed_mod.wipe(db)
        result = seed_mod.seed(db, password=args.password, members_n=args.members)
    print(json.dumps(result, indent=2, default=str))
    print(f"\nLog in with any of {', '.join(result['logins'])} — password: {args.password}")


def main() -> None:
    p = argparse.ArgumentParser(prog="python -m app.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    o = sub.add_parser("create-owner", help="create the first owner login")
    o.add_argument("--email", required=True)
    o.add_argument("--name", default="Owner")
    o.add_argument("--password", help="omit to be prompted")
    s = sub.add_parser("seed", help="load the Man of Steel demo data (development only)")
    s.add_argument("--reset", action="store_true", help="wipe existing rows first")
    s.add_argument("--password", default="ChangeMe123!")
    s.add_argument("--members", type=int, default=1240)
    sub.add_parser("sync-plans", help="load the website's membership plans and prices (app/plans.py)")
    sub.add_parser("daily", help="score churn and queue reminders now")
    sub.add_parser("frequent", help="auto check-out stale presences and drain the outbox now")
    sub.add_parser("scheduler", help="run the job scheduler in the foreground")
    args = p.parse_args()

    if args.cmd == "create-owner":
        create_owner(args)
    elif args.cmd == "seed":
        seed(args)
    elif args.cmd == "sync-plans":
        from app.plans import sync_plans

        with SessionLocal.begin() as db:
            print(json.dumps(sync_plans(db)))
    elif args.cmd in ("daily", "frequent"):
        from app import jobs

        print(json.dumps(jobs.run_daily() if args.cmd == "daily" else jobs.run_frequent(), indent=2))
    elif args.cmd == "scheduler":
        from app import jobs

        jobs.run_blocking()


if __name__ == "__main__":
    main()
