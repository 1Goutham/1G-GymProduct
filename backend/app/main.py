import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES, GZipMiddleware

from app.config import settings
from app.db import engine
from app.routers import assets, auth, finance, floor, members, notifications, search, trainers
from app.services.common import AppError

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("aathlytx")


@asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.is_production and settings.jwt_secret.startswith("dev-only"):
        raise RuntimeError("Set JWT_SECRET before running in production")
    if settings.is_production and not settings.biometric_webhook_secret:
        logger.warning("BIOMETRIC_WEBHOOK_SECRET is not set — /api/v1/biometric/events will reject every request")
    stop, task = asyncio.Event(), None
    if settings.enable_scheduler:
        from app import jobs

        task = asyncio.create_task(jobs.loop(stop))
    yield
    if task:
        stop.set()
        await task


app = FastAPI(
    title="AATHLYTX API",
    version="0.1.0",
    summary="Gym CRM + ERP: members, subscriptions, billing, live biometric floor, trainers, equipment, procurement, finance.",
    lifespan=lifespan,
    **({} if (settings.api_docs if settings.api_docs is not None else not settings.is_production) else {"docs_url": None, "redoc_url": None, "openapi_url": None}),
)

# JSON lists shrink ~6×; SSE and images are left alone.
app.add_middleware(GZipMiddleware, minimum_size=1024, exclude_content_types=(*DEFAULT_EXCLUDED_CONTENT_TYPES, "image/jpeg", "image/png", "image/webp"))
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(AppError)
async def app_error(_: Request, exc: AppError):
    return JSONResponse({"detail": exc.message}, status_code=exc.status)


@app.exception_handler(IntegrityError)
async def integrity_error(_: Request, exc: IntegrityError):
    logger.warning("integrity error: %s", exc.orig)
    return JSONResponse({"detail": "That conflicts with an existing record"}, status_code=409)


API = "/api/v1"
for r in (auth.router, members.router, finance.router, trainers.router, assets.router, floor.router, notifications.router, search.router):
    app.include_router(r, prefix=API)
app.include_router(floor.iclock)  # terminals expect /iclock/… at the host root


@app.get("/health", tags=["system"])
def health() -> dict:
    with engine.connect() as c:
        c.execute(text("SELECT 1"))
    return {"ok": True, "env": settings.environment}
