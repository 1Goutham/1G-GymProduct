"""Demo data — a Python port of the frontend's lib/data/seed.ts (Man of Steel, Coimbatore).

Unlike the in-memory demo, everything is written through the real tables:
subscription history, invoices, payments, ledger, attendance, presence.
Deterministic (seeded PRNG) apart from "now".
"""

import random
from datetime import time, timedelta
from decimal import Decimal

from sqlalchemy import insert, select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import Base
from app.models import (
    ActivityLog,
    AttendanceEvent,
    Device,
    Equipment,
    FaultReport,
    Freeze,
    InventoryItem,
    Invoice,
    Member,
    Payment,
    Plan,
    POLine,
    Presence,
    PurchaseOrder,
    ServiceTicket,
    StaffUser,
    Subscription,
    Trainer,
    TrainerSession,
    Transaction,
    Vendor,
    Zone,
)
from app.models.enums import (
    ActivityKind,
    DeviceKind,
    Direction,
    EquipmentCategory,
    EquipmentStatus,
    EventSource,
    FaultStatus,
    Gender,
    InventoryCategory,
    InvoiceStatus,
    Method,
    PayMethod,
    PersonType,
    POSource,
    POStatus,
    ReporterRole,
    Role,
    SessionKind,
    Severity,
    TicketStatus,
    TicketType,
    TxCategory,
    TxKind,
)
from app.security import hash_password
from app.services import insights
from app.services.billing import gst_part
from app.services.membership import period_end, refresh_member_cache
from app.timeutil import add_months, local_to_utc, to_local, utcnow
from app.timeutil import today as local_today

D = Decimal

from app.plans import GYM_PLANS as PLANS  # the website's prices
ZONES = [
    ("cardio", "Cardio deck", 40, 4, 4, 40, 22),
    ("strength", "Strength floor", 50, 48, 4, 48, 30),
    ("free", "Free weights", 34, 4, 30, 40, 26),
    ("functional", "Functional turf", 22, 48, 38, 26, 18),
    ("studio", "Studio", 24, 78, 38, 18, 18),
]
FIRST_F = ["Aishwarya", "Priya", "Divya", "Keerthana", "Meera", "Nandini", "Sowmya", "Lakshmi", "Harini", "Janani", "Kavya", "Shruti", "Ananya", "Revathi", "Deepika", "Swathi", "Pooja", "Ishita", "Varsha", "Nithya", "Sneha", "Tanvi", "Aditi", "Bhavana", "Gayathri"]
FIRST_M = ["Arjun", "Karthik", "Vignesh", "Rahul", "Surya", "Pranav", "Aravind", "Naveen", "Gokul", "Hari", "Rohit", "Sanjay", "Vikram", "Ashwin", "Dinesh", "Bala", "Sriram", "Mohan", "Aditya", "Kiran", "Rajesh", "Varun", "Manoj", "Siddharth", "Deepak", "Ajay", "Nikhil"]
LAST = ["Raman", "Krishnan", "Subramanian", "Iyer", "Natarajan", "Venkatesh", "Rao", "Menon", "Pillai", "Reddy", "Shankar", "Ganesan", "Murugan", "Sundaram", "Nair", "Chandran", "Balaji", "Rajan", "Kumar", "Srinivasan", "Prakash", "Mani", "Sekar", "Devan", "Joseph", "Thomas", "Fernandes", "Khan", "Sharma", "Gupta"]
GOALS = ["Fat loss", "Muscle gain", "General fitness", "Strength", "Endurance", "Mobility", "Rehab", "Sports performance"]
TRAINERS = [
    ("Vikram Natarajan", "Head coach", ["Strength", "Powerlifting"], 5.5, 13.5, 1200, 210),
    ("Meera Iyer", "Senior trainer", ["Fat loss", "HIIT"], 5, 13, 1000, 340),
    ("Karthik Raman", "Trainer", ["Hypertrophy", "Nutrition"], 6, 14, 900, 28),
    ("Divya Menon", "Yoga & mobility", ["Yoga", "Mobility", "Rehab"], 6, 11, 1100, 160),
    ("Arjun Pillai", "Trainer", ["Functional", "CrossFit"], 14, 22.5, 900, 260),
    ("Sneha Reddy", "Senior trainer", ["Women's strength", "Postnatal"], 15, 22, 1100, 300),
    ("Rohit Shankar", "Trainer", ["Bodybuilding", "Contest prep"], 15.5, 23, 1000, 15),
    ("Ananya Krishnan", "Group instructor", ["Zumba", "Spin", "Dance"], 16, 21, 700, 190),
    ("Surya Ganesan", "Trainer", ["Athletic", "Boxing"], 13, 21, 900, 45),
    ("Harini Sundaram", "Physio", ["Rehab", "Assessment"], 9, 17, 1500, 120),
    ("Naveen Chandran", "Floor trainer", ["General fitness"], 5, 12, 600, 230),
    ("Bala Murugan", "Floor trainer", ["General fitness", "Calisthenics"], 16, 23, 600, 90),
]
VENDORS = [
    ("Technofit Services", "Cardio service & AMC", "Ramesh K.", "+91 98400 11223", 4.6, 2, True),
    ("IronWorks India", "Strength equipment", "Faizal M.", "+91 99620 44551", 4.4, 14, False),
    ("NutriSource Distributors", "Supplements", "Shalini P.", "+91 90031 77889", 4.2, 3, False),
    ("CleanPro Facility", "Consumables & housekeeping", "Joseph A.", "+91 94440 22110", 4.0, 2, False),
    ("CoolAir HVAC", "HVAC & electrical", "Senthil R.", "+91 98840 66543", 4.5, 1, True),
    ("Kural Apparel Co.", "Apparel & merchandise", "Neha S.", "+91 97910 33445", 4.3, 10, False),
]
EQUIPMENT = [
    ("Treadmill", "Cardio", "Life Fitness", "Integrity SC", "cardio", 8, 485000, 500, 1),
    ("Elliptical cross-trainer", "Cardio", "Precor", "EFX 885", "cardio", 4, 410000, 600, 1),
    ("Spin bike", "Cardio", "Keiser", "M3i", "studio", 6, 168000, 700, 1),
    ("Rowing machine", "Cardio", "Concept2", "RowErg", "cardio", 3, 112000, 900, 1),
    ("Air bike", "Cardio", "Rogue", "Echo Bike", "functional", 2, 98000, 900, 1),
    ("Stair climber", "Cardio", "StairMaster", "8 Series Gauntlet", "cardio", 2, 620000, 450, 1),
    ("Cable crossover", "Strength", "Hammer Strength", "HD Elite", "strength", 2, 520000, 800, 2),
    ("Lat pulldown", "Strength", "Life Fitness", "Insignia", "strength", 2, 265000, 900, 2),
    ("Leg press", "Strength", "Hammer Strength", "Plate-loaded LP", "strength", 2, 390000, 1000, 2),
    ("Smith machine", "Strength", "Matrix", "Magnum", "strength", 1, 345000, 1000, 2),
    ("Chest press", "Strength", "Technogym", "Selection 900", "strength", 2, 310000, 1000, 2),
    ("Leg extension / curl", "Strength", "Technogym", "Selection 900", "strength", 2, 295000, 1000, 2),
    ("Power rack", "Free weights", "Rogue", "RM-6", "free", 4, 185000, 2000, 2),
    ("Dumbbell set 2.5–50kg", "Free weights", "Eleiko", "XF", "free", 1, 640000, 3000, 2),
    ("Adjustable bench", "Free weights", "Rogue", "Adjustable 3.0", "free", 8, 42000, 2500, 2),
    ("Functional trainer", "Functional", "Matrix", "Connexus", "functional", 1, 410000, 1200, 2),
    ("Sled track", "Functional", "Torque", "Tank M1", "functional", 1, 135000, 2500, 2),
    ("HVAC — main floor", "Facility", "Daikin", "VRV X 22HP", "strength", 1, 1450000, 700, 5),
    ("Steam room", "Facility", "Tylo", "Steam Pro 9kW", "studio", 1, 520000, 600, 5),
]
INVENTORY = [
    ("SUP-WHEY-2KG", "Whey isolate 2kg — chocolate", "Supplements", 6, 10, 4200, 5499, 22, 3),
    ("SUP-CREA-300", "Creatine monohydrate 300g", "Supplements", 18, 8, 1100, 1599, 14, 3),
    ("SUP-PRE-30", "Pre-workout 30 servings", "Supplements", 4, 6, 1650, 2299, 9, 3),
    ("SUP-BAR-12", "Protein bars (box of 12)", "Supplements", 31, 15, 960, 1440, 26, 3),
    ("CON-TOWEL", "Microfibre towels", "Consumables", 140, 120, 140, None, 60, 4),
    ("CON-SANI-5L", "Equipment sanitiser 5L", "Consumables", 3, 6, 850, None, 8, 4),
    ("CON-WIPES", "Disinfectant wipes (tub)", "Consumables", 22, 20, 320, None, 30, 4),
    ("MER-TEE-M", "Man of Steel dri-fit tee", "Merchandise", 48, 20, 380, 899, 12, 6),
    ("MER-SHAKER", "Shaker bottle 700ml", "Merchandise", 9, 15, 210, 499, 18, 6),
    ("SPR-BELT-TM", "Treadmill drive belt (Integrity)", "Spares", 0, 1, 9800, None, 0.3, 1),
    ("SPR-CABLE-5M", "Steel cable 5mm (per 5m)", "Spares", 1, 2, 2400, None, 0.4, 2),
    ("SPR-PAD-BENCH", "Bench seat pad", "Spares", 0, 2, 3100, None, 0.3, 2),
]

DEMO_STAFF = [
    ("Gym Owner", "owner@example.com", Role.owner),
    ("Floor Manager", "manager@example.com", Role.manager),
    ("Front Desk", "desk@example.com", Role.frontdesk),
]


def wipe(db: Session) -> None:
    for t in reversed(Base.metadata.sorted_tables):
        db.execute(t.delete())


def hm(h: float) -> time:
    return time(int(h) % 24, int(round((h - int(h)) * 60)) % 60)


def seed(db: Session, *, password: str = "ChangeMe123!", members_n: int = 1240) -> dict:
    r = random.Random(1901)
    now = utcnow()
    today = local_today()
    nl = to_local(now)
    h_now = nl.hour + nl.minute / 60

    def between(a: float, b: float) -> float:
        return a + r.random() * (b - a)

    # ── Staff, plans, zones ─────────────────────────────────────────────
    for name, email, role in DEMO_STAFF:
        db.add(StaffUser(name=name, email=email, password_hash=hash_password(password), role=role))
    plans = {code: Plan(code=code, name=name, duration_months=m, price=D(p)) for code, name, m, p in PLANS}
    db.add_all(plans.values())
    db.add_all(Zone(code=c, name=n, capacity=cap, x=x, y=y, w=w, h=h) for c, n, cap, x, y, w, h in ZONES)

    # ── Trainers ────────────────────────────────────────────────────────
    trainers = []
    for i, (name, role, spec, s, e, rate, hue) in enumerate(TRAINERS):
        t = Trainer(
            biometric_id=str(9001 + i),
            name=name,
            role=role,
            specialties=spec,
            rating=D(str(round(between(4.3, 4.95), 1))),
            years=r.randint(2, 12),
            shift_start=hm(s),
            shift_end=hm(e),
            monthly_salary=D(r.randint(28, 68) * 1000),
            pt_rate=D(rate),
            hue=hue,
        )
        trainers.append(t)
    db.add_all(trainers)

    vendors = [Vendor(name=n, category=c, contact=ct, phone=ph, rating=D(str(rt)), lead_days=ld, amc=amc) for n, c, ct, ph, rt, ld, amc in VENDORS]
    db.add_all(vendors)
    devices = [
        Device(name="Main entrance", model="ZKTeco SpeedFace-V5L", serial="CKUH224960231", location="Lobby · turnstile A", kind=DeviceKind.entry, ip="192.168.1.41", templates=1252, firmware="ZAM180-NF24VB-Ver1.2.11", last_heartbeat_at=now),
        Device(name="Exit gate", model="ZKTeco SpeedFace-V5L", serial="CKUH224960298", location="Lobby · turnstile B", kind=DeviceKind.exit, ip="192.168.1.42", templates=1252, firmware="ZAM180-NF24VB-Ver1.2.11", last_heartbeat_at=now),
        Device(name="Staff room", model="eSSL X990 (fingerprint)", serial="BOCK193460077", location="Back office", kind=DeviceKind.staff, ip="192.168.1.45", templates=18, firmware="Ver 6.60 Apr 2024", last_heartbeat_at=now),
        Device(name="Ladies' studio", model="ZKTeco ProFace X", serial="CN9V231120044", location="Level 1 · studio door", kind=DeviceKind.entry, ip="192.168.1.47", templates=548, firmware="ZMM510-NF24HA-Ver1.0.9", last_heartbeat_at=now - timedelta(minutes=47)),
    ]
    db.add_all(devices)
    db.flush()
    entry, exit_, staff_dev, studio = devices

    # ── Members, subscriptions, invoices, payments ──────────────────────
    plan_mix = ["monthly", "monthly", "monthly", "quarterly", "quarterly", "half", "annual", "annual", "monthly"]
    used_phones: set[str] = set()
    members: list[tuple[Member, dict]] = []
    for i in range(members_n):
        gender = Gender.F if r.random() < 0.44 else Gender.M
        name = f"{r.choice(FIRST_F if gender == Gender.F else FIRST_M)} {r.choice(LAST)}"
        phone = f"+91 9{r.randint(100000000, 999999999)}"
        while phone in used_phones:
            phone = f"+91 9{r.randint(100000000, 999999999)}"
        used_phones.add(phone)
        code = r.choice(plan_mix)
        p = plans[code]
        cycle = p.duration_months * 30
        joined_days_ago = r.randint(3, 900)
        lapsed = r.random() < 0.09
        if lapsed:
            last_end = today - timedelta(days=r.randint(1, 40))
        else:
            cur_start = today - timedelta(days=joined_days_ago % cycle)
            last_end = period_end(cur_start, p.duration_months)
        n_periods = min(12, joined_days_ago // cycle + 1)
        periods = []
        end = last_end
        for _ in range(n_periods):
            start = add_months(end + timedelta(days=1), -p.duration_months)
            periods.insert(0, (start, end))
            end = start - timedelta(days=1)
        engagement = r.random()
        visits30 = r.randint(0, 2) if lapsed else round(engagement**0.8 * 26)
        m = Member(
            member_code=f"tmp-m{i}",
            biometric_id=f"tmp-b{i}",
            name=name,
            phone=phone,
            gender=gender,
            dob=today - timedelta(days=r.randint(17, 58) * 365 + r.randint(0, 364)),
            goal=r.choice(GOALS),
            trainer=r.choice(trainers) if r.random() < 0.18 else None,
            joined_on=periods[0][0],
        )
        meta = {
            "plan": p,
            "periods": periods,
            "visits30": visits30,
            "unpaid": r.random() < 0.035 and not lapsed,
            "frozen": r.random() < 0.02 and not lapsed and last_end > today + timedelta(days=12),
            "habit": between(5.4, 9.6) if r.random() < 0.42 else between(11, 14.5) if r.random() < 0.15 else between(16.5, 21.8),
            "stay": r.randint(42, 95),
            "discount": D(500) if r.random() < 0.1 else D(0),
        }
        members.append((m, meta))
    db.add_all(m for m, _ in members)
    db.flush()
    for m, _ in members:  # same id-derived codes the API assigns
        m.member_code, m.biometric_id = f"M{1000 + m.id}", str(1000 + m.id)

    sub_rows: list[Subscription] = []
    for m, meta in members:
        p = meta["plan"]
        prev = None
        for start, end in meta["periods"]:
            s = Subscription(member_id=m.id, plan_id=p.id, start_date=start, end_date=end, price=p.price, discount=meta["discount"], renewed_from_id=None)
            s._prev = prev  # type: ignore[attr-defined]
            sub_rows.append(s)
            prev = s
        meta["subs"] = sub_rows[-len(meta["periods"]) :]
    db.add_all(sub_rows)
    db.flush()
    for s in sub_rows:
        if s._prev is not None:  # type: ignore[attr-defined]
            s.renewed_from_id = s._prev.id  # type: ignore[attr-defined]

    invoices, payments_meta = [], []
    for m, meta in members:
        subs = meta["subs"]
        for k, s in enumerate(subs):
            amount = s.price - s.discount
            is_current = k == len(subs) - 1
            first = k == 0
            desc = f"{meta['plan'].name} {'membership' if first else 'renewal'}"
            if is_current and meta["unpaid"]:
                issued = today - timedelta(days=r.randint(2, 40))
                inv = Invoice(invoice_no=f"tmp-{len(invoices)}", member_id=m.id, subscription_id=s.id, description=desc, category=TxCategory.memberships, amount=amount, gst_amount=gst_part(amount), issued_on=issued, due_on=issued + timedelta(days=settings.invoice_due_days), status=InvoiceStatus.open)
            else:
                issued = min(s.start_date, today)
                inv = Invoice(invoice_no=f"tmp-{len(invoices)}", member_id=m.id, subscription_id=s.id, description=desc, category=TxCategory.memberships, amount=amount, gst_amount=gst_part(amount), amount_paid=amount, issued_on=issued, due_on=issued, status=InvoiceStatus.paid)
                paid_at = local_to_utc(issued, between(7, 21))
                if paid_at > now:
                    paid_at = now - timedelta(minutes=r.randint(5, 600))
                inv.paid_at = paid_at
                payments_meta.append((inv, paid_at, r.choice([PayMethod.UPI, PayMethod.UPI, PayMethod.UPI, PayMethod.Card, PayMethod.Cash]), m.name))
            invoices.append(inv)
    db.add_all(invoices)
    db.flush()
    for inv in invoices:
        inv.invoice_no = f"INV-{5200 + inv.id}"
    pays = [Payment(invoice_id=inv.id, member_id=inv.member_id, amount=inv.amount, method=meth, paid_at=ts, reference=None) for inv, ts, meth, _ in payments_meta]
    db.add_all(pays)
    db.flush()
    db.execute(
        insert(Transaction),
        [
            {"ts": ts, "kind": TxKind.in_, "category": TxCategory.memberships, "label": f"{inv.description} — {name}", "amount": inv.amount, "method": meth, "payment_id": pay.id, "ref_type": "invoice", "ref_id": inv.id}
            for (inv, ts, meth, name), pay in zip(payments_meta, pays, strict=True)
        ],
    )

    # Freezes: push the current period out by the frozen days
    for m, meta in members:
        if meta["frozen"]:
            s = meta["subs"][-1]
            f_from = max(s.start_date, today - timedelta(days=r.randint(1, 10)))
            f_to = today + timedelta(days=r.randint(3, 20))
            days = (f_to - f_from).days + 1
            db.add(Freeze(member_id=m.id, subscription_id=s.id, from_date=f_from, to_date=f_to, reason=r.choice(["Travel", "Injury", "Exams", "Work trip"])))
            s.end_date += timedelta(days=days)
            s.frozen_days = days

    # ── Attendance (30 days) + who's inside now ─────────────────────────
    events: list[dict] = []
    presence: list[dict] = []
    for m, meta in members:
        covered = [(s.start_date, s.end_date) for s in meta["subs"]]
        n = meta["visits30"]
        day_offsets = sorted(r.sample(range(0, 30), min(n, 30)))
        if n == 0:
            day_offsets = [r.randint(14, 60)]
        for off in day_offsets:
            d = today - timedelta(days=off)
            if not any(a <= d <= b for a, b in covered) or (meta["frozen"] and off < 3):
                continue
            hr = min(settings.close_hour - 1.2, max(settings.open_hour + 0.1, meta["habit"] + between(-0.7, 0.7)))
            t_in = local_to_utc(d, hr)
            if t_in > now:
                continue
            t_out = t_in + timedelta(minutes=meta["stay"] * between(0.8, 1.2))
            dev = studio if m.gender == Gender.F and r.random() < 0.15 and off > 0 else entry
            method = r.choices([Method.face, Method.finger, Method.palm, Method.card], [72, 18, 6, 4])[0]
            base = {"person_type": PersonType.member, "member_id": m.id, "trainer_id": None, "user_pin": m.biometric_id, "name": m.name, "method": method, "verified": True, "note": None, "source": EventSource.seed}
            events.append({**base, "ts": t_in, "device_id": dev.id, "direction": Direction.in_})
            if t_out <= now:
                events.append({**base, "ts": t_out, "device_id": exit_.id, "direction": Direction.out})
            else:
                presence.append({"person_key": f"m:{m.id}", "person_type": PersonType.member, "member_id": m.id, "trainer_id": None, "entered_at": t_in})
        # lapsed members who still try the gate
        if meta["subs"][-1].end_date < today and r.random() < 0.06:
            ts = local_to_utc(today, min(h_now - 0.1, meta["habit"]))
            if ts < now and ts > local_to_utc(today, settings.open_hour):
                events.append({"person_type": PersonType.member, "member_id": m.id, "trainer_id": None, "user_pin": m.biometric_id, "name": m.name, "method": Method.face, "verified": False, "note": "Membership expired — gate held", "source": EventSource.seed, "ts": ts, "device_id": entry.id, "direction": Direction.in_})

    for t in trainers:
        s, e = t.shift_start.hour + t.shift_start.minute / 60, t.shift_end.hour + t.shift_end.minute / 60
        for off in range(0, 7):
            d = today - timedelta(days=off)
            t_in = local_to_utc(d, s)
            if t_in > now:
                continue
            base = {"person_type": PersonType.trainer, "member_id": None, "trainer_id": t.id, "user_pin": t.biometric_id, "name": t.name, "method": Method.finger, "verified": True, "note": None, "source": EventSource.seed, "device_id": staff_dev.id}
            events.append({**base, "ts": t_in, "direction": Direction.in_})
            t_out = local_to_utc(d, e)
            if t_out <= now:
                events.append({**base, "ts": t_out, "direction": Direction.out})
                if off == 0:
                    t.last_punch_at = t_out
            elif off == 0:
                t.on_floor = True
                t.last_punch_at = t_in
                presence.append({"person_key": f"t:{t.id}", "person_type": PersonType.trainer, "member_id": None, "trainer_id": t.id, "entered_at": t_in})
    events.append({"person_type": PersonType.unknown, "member_id": None, "trainer_id": None, "user_pin": "?", "name": "Unregistered face", "method": Method.face, "verified": False, "note": "No matching template", "source": EventSource.seed, "ts": now - timedelta(minutes=12), "device_id": entry.id, "direction": Direction.in_})
    for e in events:  # DATETIME has whole seconds; keep seeded rows identical across MySQL and SQLite
        e["ts"] = e["ts"].replace(microsecond=0)
    for pr in presence:
        pr["entered_at"] = pr["entered_at"].replace(microsecond=0)
    events.sort(key=lambda e: e["ts"])
    for chunk in range(0, len(events), 5000):
        db.execute(insert(AttendanceEvent), events[chunk : chunk + 5000])
    if presence:
        db.execute(insert(Presence), presence)

    # ── Today's sessions ────────────────────────────────────────────────
    active_members = [m for m, meta in members if meta["subs"][-1].end_date >= today][:400]
    for t in trainers:
        group = t.role in ("Group instructor", "Yoga & mobility")
        s, e = t.shift_start.hour + t.shift_start.minute / 60, t.shift_end.hour + t.shift_end.minute / 60
        h = int(s) + (0 if s == int(s) else 1)
        while h < e - 0.5:
            if r.random() < (0.45 if group else 0.62):
                kind = SessionKind.class_ if group else SessionKind.assessment if t.role == "Physio" else SessionKind.pt
                m = None if kind == SessionKind.class_ else r.choice(active_members)
                title = f"{r.choice(t.specialties)} class" if kind == SessionKind.class_ else "Movement assessment" if kind == SessionKind.assessment else f"PT · {m.name.split(' ')[0]}"
                db.add(
                    TrainerSession(
                        trainer_id=t.id,
                        member_id=m.id if m else None,
                        title=title,
                        kind=kind,
                        starts_at=local_to_utc(today, h + (0.5 if r.random() < 0.3 else 0)),
                        minutes=45 if kind == SessionKind.class_ else 30 if kind == SessionKind.assessment else 60,
                        zone="studio" if kind == SessionKind.class_ else r.choice(["strength", "free", "functional"]),
                        capacity=20 if kind == SessionKind.class_ else None,
                        booked=r.randint(9, 20) if kind == SessionKind.class_ else None,
                    )
                )
            h += 1

    # ── Equipment, faults, tickets ──────────────────────────────────────
    equipment: dict[str, Equipment] = {}
    for name, cat, brand, model, zone, count, cost, interval, vendor_ix in EQUIPMENT:
        for k in range(count):
            age = r.randint(120, 1600)
            daily = between(6, 11) if cat == "Cardio" else 17 if cat == "Facility" else between(2, 7)
            since = round(between(0.15, 1.25) * interval)
            full = f"{name} {k + 1}" if count > 1 else name
            purchased = today - timedelta(days=age)
            e = Equipment(
                tag=f"{name.split(' ')[0][:3].upper()}-{k + 1:02d}",
                name=full,
                category=EquipmentCategory(cat),
                brand=brand,
                model=model,
                zone=zone,
                purchased_on=purchased,
                cost=D(cost),
                warranty_until=purchased + timedelta(days=(3 if cat == "Cardio" else 5) * 365),
                usage_hours=round(age * daily),
                hours_since_service=since,
                service_interval_hours=interval,
                last_service_at=now - timedelta(days=round(since / daily)),
                next_service_on=today + timedelta(days=max(-30, min(180, round((interval - since) / daily)))),
                vendor=vendors[vendor_ix - 1],
            )
            equipment[full] = e
    # unique tags: some names share a 3-letter prefix (Leg press / Leg extension…)
    seen: dict[str, int] = {}
    for e in equipment.values():
        if e.tag in seen:
            seen[e.tag] += 1
            e.tag = f"{e.tag}{chr(64 + seen[e.tag])}"
        else:
            seen[e.tag] = 1
    db.add_all(equipment.values())
    tm3, tm6, cable, spin4, hvac = equipment["Treadmill 3"], equipment["Treadmill 6"], equipment["Cable crossover 2"], equipment["Spin bike 4"], equipment["HVAC — main floor"]
    tm3.status, tm3.hours_since_service = EquipmentStatus.down, 690
    tm6.status, tm6.hours_since_service = EquipmentStatus.attention, 610
    cable.status = EquipmentStatus.attention
    spin4.hours_since_service = 840
    hvac.hours_since_service = 655
    db.flush()
    v1, v5 = vendors[0], vendors[4]
    rower2, tm1 = equipment["Rowing machine 2"], equipment["Treadmill 1"]
    st1 = ServiceTicket(equipment_id=tm3.id, vendor_id=v1.id, type=TicketType.breakdown, status=TicketStatus.awaiting_parts, opened_at=now - timedelta(hours=25), scheduled_for=now + timedelta(hours=20), cost=D(18500), notes="Drive belt + motor brushes ordered. Technician revisit tomorrow 7am.", sla_hours=48)
    st2 = ServiceTicket(equipment_id=hvac.id, vendor_id=v5.id, type=TicketType.amc, status=TicketStatus.scheduled, opened_at=now - timedelta(days=2), scheduled_for=now + timedelta(days=2), cost=D(0), notes="Quarterly AMC — filter wash, gas pressure check.", sla_hours=72)
    st3 = ServiceTicket(equipment_id=spin4.id, vendor_id=v1.id, type=TicketType.preventive, status=TicketStatus.scheduled, opened_at=now - timedelta(days=1), scheduled_for=now + timedelta(days=3), cost=D(2200), notes="Brake pad + crank bearing check.", sla_hours=96)
    st4 = ServiceTicket(equipment_id=rower2.id, vendor_id=v1.id, type=TicketType.breakdown, status=TicketStatus.completed, opened_at=now - timedelta(days=9), scheduled_for=now - timedelta(days=8), closed_at=now - timedelta(days=8), cost=D(3400), notes="Chain lubricated, idler replaced.", sla_hours=48, next_service_on=today + timedelta(days=82))
    st5 = ServiceTicket(equipment_id=tm1.id, vendor_id=v1.id, type=TicketType.preventive, status=TicketStatus.completed, opened_at=now - timedelta(days=16), scheduled_for=now - timedelta(days=15), closed_at=now - timedelta(days=15), cost=D(2800), notes="Deck waxed, belt tension calibrated.", sla_hours=96, next_service_on=today + timedelta(days=75))
    db.add_all([st1, st2, st3, st4, st5])
    db.flush()
    db.add_all(
        [
            FaultReport(equipment_id=tm3.id, reported_by="Karthik Raman", role=ReporterRole.trainer, issue="Belt slipping at speeds above 10 km/h, burning smell from motor housing.", severity=Severity.high, created_at=now - timedelta(hours=26), status=FaultStatus.in_service, ticket_id=st1.id),
            FaultReport(equipment_id=tm6.id, reported_by="Priya Venkatesh", role=ReporterRole.member, issue="Console resets mid-run; incline stuck at 4%.", severity=Severity.medium, created_at=now - timedelta(hours=5)),
            FaultReport(equipment_id=cable.id, reported_by="Vikram Natarajan", role=ReporterRole.trainer, issue="Left cable frayed near the top pulley — needs replacement before it snaps.", severity=Severity.high, created_at=now - timedelta(hours=3)),
            FaultReport(equipment_id=equipment["Adjustable bench 5"].id, reported_by="Rahul Iyer", role=ReporterRole.member, issue="Seat pad torn, foam visible.", severity=Severity.low, created_at=now - timedelta(days=3)),
            FaultReport(equipment_id=rower2.id, reported_by="Meera Iyer", role=ReporterRole.trainer, issue="Chain noise on the recovery stroke.", severity=Severity.low, created_at=now - timedelta(days=9), status=FaultStatus.resolved, ticket_id=st4.id),
        ]
    )

    # ── Inventory & purchase orders ─────────────────────────────────────
    items = {}
    for sku, name, cat, stock, rp, cost, price, usage, vix in INVENTORY:
        items[name] = InventoryItem(sku=sku, name=name, category=InventoryCategory(cat), stock=stock, reorder_point=rp, unit_cost=D(cost), price=D(price) if price else None, monthly_usage=D(str(usage)), vendor=vendors[vix - 1])
    db.add_all(items.values())
    db.flush()
    pos = [
        ("Treadmill 3 — drive belt & brushes", 1, [("Treadmill drive belt (Integrity)", 1, 9800), ("Motor brush set", 1, 4200)], POStatus.ordered, "Vikram Natarajan", now - timedelta(hours=24), now + timedelta(hours=18), "Breakdown ticket ST-1"),
        ("Monthly housekeeping consumables", 4, [("Microfibre towels", 100, 140), ("Disinfectant wipes (tub)", 30, 320)], POStatus.received, "Front desk", now - timedelta(days=8), now - timedelta(days=5), "Monthly restock"),
        ("Kettlebell set expansion (8–32kg)", 2, [("Competition kettlebell", 10, 4800)], POStatus.pending, "Arjun Pillai", now - timedelta(days=2), None, "Functional class waitlist is 2× capacity on Tue/Thu."),
        ("Spin studio sound system", 6, [("JBL PRX 915 speakers", 2, 68000)], POStatus.rejected, "Ananya Krishnan", now - timedelta(days=20), None, "Upgrade class experience"),
    ]
    for n, (title, vix, lines, st, by, created, expected, reason) in enumerate(pos):
        po = PurchaseOrder(po_no=f"tmp-po{n}", title=title, vendor=vendors[vix - 1], status=st, requested_by=by, created_at=created, expected_at=expected, reason=reason, source=POSource.manual)
        po.lines = [POLine(name=ln, qty=q, unit_cost=D(c), inventory_item_id=items[ln].id if ln in items else None) for ln, q, c in lines]
        db.add(po)
        db.flush()
        po.po_no = f"PO-{1000 + po.id}"

    # ── Ledger: 12 months of non-membership income and costs ────────────
    txs = []
    first = today.replace(day=1)
    for k in range(11, -1, -1):
        month = add_months(first, -k)
        mon = month.month - 1
        growth = 1 + (11 - k) * 0.018
        days_in = (add_months(month, 1) - timedelta(days=1)).day
        last_day = today.day if k == 0 else days_in
        partial = min(1, today.day / 30) if k == 0 else 1

        def spread(cat: TxCategory, kind: TxKind, label: str, total: float, method: PayMethod, parts: int = 4) -> None:
            for j in range(parts):
                day = min(last_day, 1 + j * max(1, last_day // parts) + r.randint(0, max(0, last_day // parts - 1)))
                ts = local_to_utc(month.replace(day=day), between(9, 20))
                if ts > now:
                    ts = now - timedelta(minutes=r.randint(10, 300))
                txs.append({"ts": ts, "kind": kind, "category": cat, "label": label, "amount": D(round(total / parts)), "method": method})

        spread(TxCategory.pt, TxKind.in_, "PT package (12 sessions)", 410000 * growth * between(0.9, 1.1) * partial, PayMethod.UPI, 6)
        spread(TxCategory.retail, TxKind.in_, "Supplement & merch sales", 132000 * between(0.85, 1.15) * partial, PayMethod.UPI, 6)
        spread(TxCategory.other_income, TxKind.in_, "Day passes & lockers", 48000 * between(0.7, 1.3) * partial, PayMethod.Cash, 3)
        if k > 0 or today.day >= 28:
            spread(TxCategory.payroll, TxKind.out, "Staff salaries", 612000, PayMethod.Bank, 1)
        spread(TxCategory.rent, TxKind.out, "Premises rent", 350000, PayMethod.Bank, 1)
        spread(TxCategory.utilities, TxKind.out, "Electricity — TNEB & water", (168000 if 2 <= mon <= 5 else 128000) * between(0.92, 1.08) * partial, PayMethod.Bank, 2)
        spread(TxCategory.maintenance, TxKind.out, "Technician visits", 52000 * between(0.6, 1.6) * partial, PayMethod.Bank, 2)
        spread(TxCategory.marketing, TxKind.out, "Instagram & Facebook ads", 95000 * between(0.7, 1.3) * partial, PayMethod.Card, 2)
        spread(TxCategory.procurement, TxKind.out, "Vendor payments", 118000 * between(0.6, 1.4) * partial, PayMethod.Bank, 2)
        spread(TxCategory.other_expense, TxKind.out, "Housekeeping & sundries", 36000 * between(0.8, 1.2) * partial, PayMethod.Cash, 2)
    db.execute(insert(Transaction), txs)

    db.add_all(
        [
            ActivityLog(ts=now - timedelta(hours=3), kind=ActivityKind.equipment, text="Vikram reported a frayed cable on Cable crossover 2"),
            ActivityLog(ts=now - timedelta(hours=5), kind=ActivityKind.equipment, text="Member reported console resets on Treadmill 6"),
            ActivityLog(ts=now - timedelta(hours=24), kind=ActivityKind.purchase, text="Treadmill 3 parts order sent to Technofit Services"),
            ActivityLog(ts=now - timedelta(minutes=47), kind=ActivityKind.device, text="Ladies' studio terminal stopped sending heartbeats"),
            ActivityLog(ts=now - timedelta(days=2), kind=ActivityKind.purchase, text="Arjun requested 10 kettlebells"),
        ]
    )
    db.flush()
    refresh_member_cache(db)
    scored = insights.score_churn(db)
    return {
        "members": members_n,
        "subscriptions": len(sub_rows),
        "invoices": len(invoices),
        "attendance_events": len(events),
        "inside_now": sum(1 for p in presence if p["person_type"] == PersonType.member),
        "churn_scored": scored,
        "logins": [e for _, e, _ in DEMO_STAFF],
    }


def has_data(db: Session) -> bool:
    return db.scalar(select(Member.id).limit(1)) is not None
