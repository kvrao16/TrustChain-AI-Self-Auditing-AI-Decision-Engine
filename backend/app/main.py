"""TrustChain AI - FastAPI application entry point.

Run:  uvicorn app.main:app --reload --port 8000   (from the backend/ folder)
Docs: http://localhost:8000/docs
"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import services
from .config import APP_VERSION, CORS_ORIGINS, MODEL_PATH
from .database import Base, SessionLocal, engine
from .engine.classifier import Classifier
from .routes import analysis, insights, records

log = logging.getLogger("trustchain")


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        services.ensure_default_policy(db)
    app.state.classifier = Classifier(MODEL_PATH)
    yield


app = FastAPI(title="TrustChain AI", version=APP_VERSION, lifespan=lifespan,
              description="Self-auditing AI decision engine (SNH-AI-05).")
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_credentials=False,
                   allow_methods=["GET", "POST", "PUT"], allow_headers=["Content-Type"])


@app.exception_handler(RequestValidationError)
async def validation_handler(_: Request, exc: RequestValidationError):
    errors = [{"field": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]} for e in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": "Invalid input", "errors": errors})


@app.exception_handler(Exception)
async def unhandled_handler(_: Request, exc: Exception):
    log.exception("Unhandled error: %s", exc)  # full detail stays in server logs only
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


@app.get("/api/health")
def health():
    return {"status": "ok", "version": APP_VERSION, "model_loaded": hasattr(app.state, "classifier")}


app.include_router(analysis.router)
app.include_router(records.router)
app.include_router(insights.router)
