"""TraceLab API.

    uvicorn app.main:app --reload --port 8000
"""
from __future__ import annotations

import os

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .executor import get_executor
from .schema import TraceRequest, ValidateRequest, ValidateResponse
from .service import STORE, run_trace, run_validate

app = FastAPI(title="TraceLab", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("TRACELAB_CORS_ORIGINS", "http://localhost:3000").split(","),
    allow_methods=["GET", "POST"],
    allow_headers=["content-type"],
)


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "executor": get_executor().name}


@app.post("/api/validate", response_model=ValidateResponse)
def validate_endpoint(req: ValidateRequest, syntax: bool = True) -> ValidateResponse:
    """`?syntax=false` skips the sandbox compile: static checks + suggestions only (fast, for typing)."""
    return run_validate(req, syntax=syntax)


@app.post("/api/trace")
def trace_endpoint(req: TraceRequest) -> JSONResponse:
    status, body = run_trace(req)
    return JSONResponse(body, status_code=status)


@app.get("/api/trace/{trace_id}/step/{n}")
def step_endpoint(trace_id: str, n: int) -> dict:
    resp = STORE.get(trace_id)
    if resp is None:
        raise HTTPException(404, "trace not found (expired or never created)")
    steps = resp["steps"]
    if not 0 <= n < len(steps):
        raise HTTPException(404, f"step {n} out of range (0..{len(steps) - 1})")
    return steps[n]
