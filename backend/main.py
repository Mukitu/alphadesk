"""AlphaDesk FastAPI Production Backend (alpha.mukisoft.tech).

Serves quantitative stock intelligence, live OHLCV series, 20 institutional
technical indicators, Confluence Scores, XGBoost 5-day breakout probabilities,
ML retrain triggers, and Paddle billing webhook processing.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import math
import os
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

import httpx
import joblib
import numpy as np
import pandas as pd
import yfinance as yf
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from backend.ml.indicators import (
    FEATURE_COLUMNS,
    attach_market_regime_features,
    build_benchmark_regime_frame,
    build_executive_summary,
    classify_signal,
    compute_confluence_score,
    compute_indicators,
    extract_latest_indicators,
)
from backend.ml.universe import US_STOCK_UNIVERSE, get_sectors, get_stock_meta

# Load environment variables from backend/.env (override empty/stale shell vars)
BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env", override=True)

APP_NAME = os.getenv("APP_NAME", "AlphaDesk")
APP_DOMAIN = os.getenv("APP_DOMAIN", "alpha.mukisoft.tech")
SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "").strip()
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
ADMIN_API_KEY = os.getenv("ADMIN_API_KEY", "").strip()
PADDLE_WEBHOOK_SECRET = os.getenv("PADDLE_WEBHOOK_SECRET", "").strip()
PADDLE_API_KEY = os.getenv("PADDLE_API_KEY", "").strip()
PADDLE_PRICE_ID = os.getenv("PADDLE_PRICE_ID", "").strip()
PADDLE_PRODUCT_ID = (
    os.getenv("PADDLE_PRODUCT_ID", "pro_01man6cky65kzs11spv5dhpn72").strip()
    or "pro_01man6cky65kzs11spv5dhpn72"
)
PADDLE_ENV = os.getenv("PADDLE_ENV", "production").strip().lower()
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_MODEL = os.getenv("GROQ_MODEL", "qwen/qwen3.8-27b").strip() or "qwen/qwen3.8-27b"
OWNER_SUPER_ADMIN_EMAIL = "mukituislamnishat@gmail.com"

DEFAULT_ORIGINS = [
    "http://localhost:5173",
    "http://localhost:3000",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:3000",
    "https://alpha.mukisoft.tech",
]
_env_origins = os.getenv("ALLOWED_ORIGINS", "")
ALLOWED_ORIGINS = sorted(
    set(DEFAULT_ORIGINS + [o.strip() for o in _env_origins.split(",") if o.strip()])
)

MODEL_DIR = BASE_DIR / "ml" / "models"
MODEL_PATH = MODEL_DIR / "alphadesk_xgb.pkl"
FEATURES_PATH = MODEL_DIR / "features.json"

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
)
logger = logging.getLogger("alphadesk.api")

# Lightweight process-level caches
_MODEL_STATE: dict[str, Any] = {
    "model": None,
    "features": FEATURE_COLUMNS,
    "metadata": None,
}
_STOCK_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_CACHE_TTL_SECONDS = 300  # 5 minutes
_AI_BRIEF_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_AI_BRIEF_TTL_SECONDS = 900  # 15 minutes
_AI_BRIEF_RATE_LIMIT: dict[str, list[float]] = {}
_AI_BRIEF_MAX_RL_KEYS = 2000
_PROCESSED_PADDLE_EVENTS: dict[str, float] = {}
_PROCESSED_PADDLE_TTL_SECONDS = 7 * 24 * 3600  # 7 days
_PROCESSED_PADDLE_MAX_ENTRIES = 2000
_ADMIN_JWT_CACHE: dict[str, tuple[float, tuple[str, str, str]]] = {}
_ADMIN_JWT_TTL_SECONDS = 60  # 60 seconds
_ADMIN_JWT_MAX_ENTRIES = 100
_REGIME_CACHE: dict[str, Any] = {"fetched_at": 0.0, "frame": None}
_REGIME_TTL_SECONDS = 1800  # 30 minutes


def _get_regime_frame() -> pd.DataFrame | None:
    """Fetch and cache SPY/QQQ macro regime bars for live v2.0 ensemble scoring."""
    now = time.monotonic()
    if _REGIME_CACHE["frame"] is not None and (now - _REGIME_CACHE["fetched_at"]) < _REGIME_TTL_SECONDS:
        return _REGIME_CACHE["frame"]
    try:
        spy_raw = yf.Ticker("SPY").history(period="2y", interval="1d", auto_adjust=True)
        qqq_raw = yf.Ticker("QQQ").history(period="2y", interval="1d", auto_adjust=True)
        frame = build_benchmark_regime_frame(spy_raw, qqq_raw)
        if not frame.empty:
            _REGIME_CACHE["frame"] = frame
            _REGIME_CACHE["fetched_at"] = now
            return frame
    except Exception as exc:
        logger.warning("Could not refresh SPY/QQQ regime frame: %s", exc)
    return _REGIME_CACHE["frame"]

# Period mapping ensuring sufficient history for EMA200 / SMA200 warm-up
_DISPLAY_BARS_BY_PERIOD: dict[str, int] = {
    "1mo": 22,
    "3mo": 65,
    "6mo": 126,
    "1y": 252,
    "2y": 504,
}


def _load_ml_model() -> None:
    """Load trained XGBoost artifact into memory if present on disk."""
    if not MODEL_PATH.exists():
        logger.warning(
            "ML model artifact not found at %s. API will serve Confluence scores until trained.",
            MODEL_PATH,
        )
        _MODEL_STATE["model"] = None
        _MODEL_STATE["metadata"] = None
        return

    try:
        # Ensure custom ensemble class module is registered before joblib.load
        import backend.ml.ensemble  # noqa: F401

        model = joblib.load(MODEL_PATH)
        metadata: dict[str, Any] | None = None
        features = FEATURE_COLUMNS
        if FEATURES_PATH.exists():
            metadata = json.loads(FEATURES_PATH.read_text(encoding="utf-8"))
            features = list(metadata.get("features") or FEATURE_COLUMNS)
        _MODEL_STATE["model"] = model
        _MODEL_STATE["features"] = features
        _MODEL_STATE["metadata"] = metadata
        logger.info("Loaded AlphaDesk ML model (%s).", MODEL_PATH.name)
    except Exception as exc:
        logger.exception("Failed to load ML model artifact: %s", exc)
        _MODEL_STATE["model"] = None
        _MODEL_STATE["metadata"] = None


def _get_supabase_client(admin: bool = False) -> Any | None:
    """Instantiate a Supabase client if credentials are configured."""
    key = SUPABASE_SERVICE_ROLE_KEY if admin else (SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY)
    if not SUPABASE_URL or not key:
        return None
    try:
        from supabase import create_client

        return create_client(SUPABASE_URL, key)
    except Exception as exc:
        logger.warning("Could not initialize Supabase client: %s", exc)
        return None


@asynccontextmanager
async def lifespan(_: FastAPI):
    logger.info("Starting %s API (%s)...", APP_NAME, APP_DOMAIN)
    _load_ml_model()
    yield
    logger.info("Shutting down %s API.", APP_NAME)


app = FastAPI(
    title=f"{APP_NAME} Quantitative Intelligence API",
    description=(
        f"Institutional-grade US equity analytics, technical confluence scoring, "
        f"and XGBoost breakout intelligence powering {APP_DOMAIN}."
    ),
    version="1.0.0",
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Request / Response Schemas
# ---------------------------------------------------------------------------


class RetrainRequest(BaseModel):
    years: int = Field(default=5, ge=2, le=15, description="Years of daily OHLCV history")
    horizon: int = Field(default=5, ge=1, le=20, description="Forward trading-day horizon")
    target_pct: float = Field(default=0.03, gt=0.005, le=0.25, description="Breakout return threshold")
    log_run: bool = Field(default=True, description="Persist run metrics to Supabase model_runs")


class ToggleProRequest(BaseModel):
    is_pro: bool
    days: int | None = Field(default=None, ge=1, le=36500, description="Grant duration in days (null = lifetime if is_pro)")
    pro_expires_at: str | None = Field(default=None, description="Explicit ISO expiry timestamp")
    subscription_status: Literal["active", "trialing", "inactive", "canceled"] | None = None


class UpdateRoleRequest(BaseModel):
    role: Literal["user", "admin", "super_admin", "analyst"]


class SuspendUserRequest(BaseModel):
    is_suspended: bool


class CouponCreateRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=40)
    discount_percent: int = Field(..., ge=1, le=100)
    max_uses: int | None = Field(default=None, ge=1)
    expires_at: str | None = None
    is_active: bool = True


class CouponUpdateRequest(BaseModel):
    code: str | None = Field(default=None, min_length=2, max_length=40)
    discount_percent: int | None = Field(default=None, ge=1, le=100)
    max_uses: int | None = None
    expires_at: str | None = None
    is_active: bool | None = None


class SettingUpsertRequest(BaseModel):
    value: str = Field(..., max_length=2000)
    description: str | None = Field(default=None, max_length=500)


class QuotaConsumeRequest(BaseModel):
    # user_id is derived strictly from the verified Supabase Bearer JWT
    user_id: str | None = None


class WatchlistToggleRequest(BaseModel):
    # user_id is derived strictly from the verified Supabase Bearer JWT
    user_id: str | None = None
    ticker: str = Field(..., min_length=1, max_length=10)


class ToggleAutoRenewRequest(BaseModel):
    auto_renew: bool


# ---------------------------------------------------------------------------
# Helper Functions
# ---------------------------------------------------------------------------


def _normalize_ticker(raw: str) -> str:
    ticker = raw.upper().strip().replace(".", "-")
    if not ticker or len(ticker) > 10:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid ticker symbol.",
        )
    allowed_chars = set("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-")
    if not set(ticker).issubset(allowed_chars):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ticker contains unsupported characters.",
        )
    return ticker


def _safe_num(val: Any, decimals: int = 4) -> float | None:
    try:
        num = float(val)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(num):
        return None
    return round(num, decimals)


def _predict_breakout_prob(ind_df: pd.DataFrame, ticker: str | None = None) -> float | None:
    model = _MODEL_STATE.get("model")
    if model is not None:
        features = _MODEL_STATE.get("features") or FEATURE_COLUMNS
        missing = [c for c in features if c not in ind_df.columns]
        if not missing:
            feat_row = ind_df.iloc[[-1]][features].replace([np.inf, -np.inf], np.nan).fillna(0.0)
            prob = float(model.predict_proba(feat_row)[0, 1])
            return round(max(0.0, min(1.0, prob)), 4)

    # Graceful fallback: read pre-computed ml_bullish_prob from Supabase public.stocks
    if ticker:
        client = _get_supabase_client(admin=False)
        if client is not None:
            try:
                resp = (
                    client.table("stocks")
                    .select("ml_bullish_prob")
                    .eq("ticker", ticker)
                    .limit(1)
                    .execute()
                )
                if resp.data and resp.data[0].get("ml_bullish_prob") is not None:
                    prob = float(resp.data[0]["ml_bullish_prob"])
                    if math.isfinite(prob):
                        return round(max(0.0, min(1.0, prob)), 4)
            except Exception as exc:
                logger.warning("Supabase ml_bullish_prob fallback failed for %s: %s", ticker, exc)
    return None


def _build_live_stock_analysis(ticker: str, period: str = "1y") -> dict[str, Any]:
    """Fetch live OHLCV history and produce full institutional stock analysis."""
    display_bars = _DISPLAY_BARS_BY_PERIOD.get(period, 252)
    fetch_period = "5y" if period == "2y" else "2y"

    yf_ticker = yf.Ticker(ticker)
    raw_df = yf_ticker.history(period=fetch_period, interval="1d", auto_adjust=True)
    if raw_df is None or raw_df.empty or len(raw_df) < 30:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Market data unavailable for ticker '{ticker}'.",
        )

    ind_df = compute_indicators(raw_df)
    regime_frame = _get_regime_frame()
    if regime_frame is not None and not regime_frame.empty:
        ind_df = attach_market_regime_features(ind_df, regime_frame)
    latest = ind_df.iloc[-1]
    prev = ind_df.iloc[-2] if len(ind_df) >= 2 else latest

    current_price = _safe_num(latest["Close"], 4) or 0.0
    prev_close = _safe_num(prev["Close"], 4) or current_price
    change_amount = round(current_price - prev_close, 4)
    change_percent = round((change_amount / prev_close) * 100.0, 4) if prev_close > 0 else 0.0
    volume = int(round(float(latest["Volume"]))) if math.isfinite(float(latest["Volume"])) else 0

    indicators = extract_latest_indicators(ind_df)
    confluence_score, breakdown = compute_confluence_score(ind_df)
    ml_bullish_prob = _predict_breakout_prob(ind_df, ticker=ticker)
    signal_label = classify_signal(
        confluence_score,
        ml_bullish_prob,
        indicators=indicators,
        current_price=current_price,
    )

    meta = get_stock_meta(ticker)
    company_name = meta["company_name"] if meta else ticker
    sector = meta["sector"] if meta else "Unknown"
    industry = meta["industry"] if meta else "Unknown"
    market_cap: float | None = None

    try:
        fast_info = yf_ticker.fast_info
        mcap = getattr(fast_info, "market_cap", None)
        if mcap is not None and math.isfinite(float(mcap)) and float(mcap) > 0:
            market_cap = round(float(mcap), 2)
    except Exception:
        pass

    if not meta:
        try:
            info = yf_ticker.info or {}
            company_name = info.get("longName") or info.get("shortName") or ticker
            sector = info.get("sector") or sector
            industry = info.get("industry") or industry
            if market_cap is None and info.get("marketCap"):
                market_cap = _safe_num(info.get("marketCap"), 2)
        except Exception:
            pass

    executive_summary = build_executive_summary(
        ticker=ticker,
        company_name=company_name,
        current_price=current_price,
        change_percent=change_percent,
        indicators=indicators,
        confluence_score=confluence_score,
        signal_label=signal_label,
        ml_bullish_prob=ml_bullish_prob,
    )

    # Chart OHLCV series + key overlay indicators
    series: list[dict[str, Any]] = []
    if period == "1d":
        intraday_df: pd.DataFrame | None = None
        try:
            intraday_df = yf_ticker.history(period="1d", interval="5m", auto_adjust=True)
            if intraday_df is None or intraday_df.empty:
                # Market closed / weekend / holiday -> grab latest completed session from 5d
                five_d = yf_ticker.history(period="5d", interval="5m", auto_adjust=True)
                if five_d is not None and not five_d.empty:
                    dates_only = pd.to_datetime(five_d.index).date
                    latest_day = max(dates_only)
                    intraday_df = five_d[dates_only == latest_day].copy()
        except Exception as exc:
            logger.warning("Intraday 1D fetch failed for %s (%s); falling back to latest daily bar.", ticker, exc)
            intraday_df = None

        if intraday_df is not None and not intraday_df.empty:
            intra_close = pd.to_numeric(intraday_df["Close"], errors="coerce")
            intra_ema20 = intra_close.ewm(span=20, min_periods=1, adjust=False).mean()
            intra_ema50 = intra_close.ewm(span=50, min_periods=1, adjust=False).mean()
            for pos, (idx, row) in enumerate(intraday_df.iterrows()):
                ts = pd.Timestamp(idx)
                date_str = ts.strftime("%Y-%m-%d %H:%M")
                series.append(
                    {
                        "date": date_str,
                        "open": _safe_num(row["Open"], 4),
                        "high": _safe_num(row["High"], 4),
                        "low": _safe_num(row["Low"], 4),
                        "close": _safe_num(row["Close"], 4),
                        "volume": int(round(float(row["Volume"]))) if math.isfinite(float(row["Volume"])) else 0,
                        "ema_20": _safe_num(intra_ema20.iloc[pos], 4),
                        "ema_50": _safe_num(intra_ema50.iloc[pos], 4),
                        "sma_200": None,
                        "bb_upper": None,
                        "bb_lower": None,
                        "rsi_14": None,
                        "macd": None,
                        "macd_signal": None,
                    }
                )
        else:
            # Final fallback: most recent daily candle(s)
            for idx, row in ind_df.tail(2).iterrows():
                series.append(
                    {
                        "date": pd.Timestamp(idx).strftime("%Y-%m-%d"),
                        "open": _safe_num(row["Open"], 4),
                        "high": _safe_num(row["High"], 4),
                        "low": _safe_num(row["Low"], 4),
                        "close": _safe_num(row["Close"], 4),
                        "volume": int(round(float(row["Volume"]))) if math.isfinite(float(row["Volume"])) else 0,
                        "ema_20": _safe_num(row.get("ema_20"), 4),
                        "ema_50": _safe_num(row.get("ema_50"), 4),
                        "sma_200": _safe_num(row.get("sma_200"), 4),
                        "bb_upper": _safe_num(row.get("bb_upper"), 4),
                        "bb_lower": _safe_num(row.get("bb_lower"), 4),
                        "rsi_14": _safe_num(row.get("rsi_14"), 2),
                        "macd": _safe_num(row.get("macd"), 4),
                        "macd_signal": _safe_num(row.get("macd_signal"), 4),
                    }
                )
    else:
        chart_df = ind_df.tail(display_bars)
        for idx, row in chart_df.iterrows():
            date_str = pd.Timestamp(idx).strftime("%Y-%m-%d")
            series.append(
                {
                    "date": date_str,
                    "open": _safe_num(row["Open"], 4),
                    "high": _safe_num(row["High"], 4),
                    "low": _safe_num(row["Low"], 4),
                    "close": _safe_num(row["Close"], 4),
                    "volume": int(round(float(row["Volume"]))) if math.isfinite(float(row["Volume"])) else 0,
                    "ema_20": _safe_num(row.get("ema_20"), 4),
                    "ema_50": _safe_num(row.get("ema_50"), 4),
                    "sma_200": _safe_num(row.get("sma_200"), 4),
                    "bb_upper": _safe_num(row.get("bb_upper"), 4),
                    "bb_lower": _safe_num(row.get("bb_lower"), 4),
                    "rsi_14": _safe_num(row.get("rsi_14"), 2),
                    "macd": _safe_num(row.get("macd"), 4),
                    "macd_signal": _safe_num(row.get("macd_signal"), 4),
                }
            )

    return {
        "ticker": ticker,
        "company_name": company_name,
        "sector": sector,
        "industry": industry,
        "current_price": current_price,
        "change": change_amount,
        "change_percent": change_percent,
        "volume": volume,
        "market_cap": market_cap,
        "confluence_score": confluence_score,
        "confluence_breakdown": breakdown,
        "ml_bullish_prob": ml_bullish_prob,
        "signal_label": signal_label,
        "pivot_point": indicators["pivot_point"],
        "support_level": indicators["support_s1"],
        "resistance_level": indicators["resistance_r1"],
        "levels": {
            "pivot_point": indicators["pivot_point"],
            "support_s1": indicators["support_s1"],
            "support_s2": indicators["support_s2"],
            "resistance_r1": indicators["resistance_r1"],
            "resistance_r2": indicators["resistance_r2"],
        },
        "indicators": indicators,
        "executive_summary": executive_summary,
        "model_loaded": _MODEL_STATE.get("model") is not None or ml_bullish_prob is not None,
        "period": period,
        "ohlcv": series,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }


def _verify_paddle_signature(raw_body: bytes, signature_header: str | None, secret: str) -> bool:
    """Verify Paddle Billing v2 webhook signature (`ts=...;h1=...`).

    Fails closed when `PADDLE_WEBHOOK_SECRET` is missing so unauthenticated
    callers cannot forge billing events in production.
    """
    if not secret:
        logger.error("PADDLE_WEBHOOK_SECRET is not configured; rejecting webhook (fail-closed).")
        return False
    if not signature_header:
        return False

    parts: dict[str, str] = {}
    for segment in signature_header.split(";"):
        if "=" in segment:
            k, v = segment.split("=", 1)
            parts[k.strip()] = v.strip()

    ts = parts.get("ts")
    h1 = parts.get("h1")
    if not ts or not h1:
        return False

    signed_payload = f"{ts}:".encode("utf-8") + raw_body
    expected = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, h1)


def _extract_client_ip(request: Request) -> str:
    """Return caller IP (honoring first proxy hop in X-Forwarded-For)."""
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        first_hop = forwarded.split(",", 1)[0].strip()
        if first_hop:
            return first_hop
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def _check_rate_limit(bucket_key: str, max_requests: int, window_seconds: int = 60) -> None:
    """In-memory sliding-window rate limiter; raises HTTP 429 when exceeded."""
    now = time.monotonic()
    cutoff = now - window_seconds
    timestamps = [t for t in _AI_BRIEF_RATE_LIMIT.get(bucket_key, []) if t > cutoff]
    if len(timestamps) >= max_requests:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Rate limit exceeded ({max_requests} requests per {window_seconds}s). Please wait and try again.",
        )
    timestamps.append(now)
    if len(_AI_BRIEF_RATE_LIMIT) >= _AI_BRIEF_MAX_RL_KEYS and bucket_key not in _AI_BRIEF_RATE_LIMIT:
        stale_keys = [k for k, v in _AI_BRIEF_RATE_LIMIT.items() if not v or v[-1] <= cutoff]
        for k in stale_keys[:200]:
            _AI_BRIEF_RATE_LIMIT.pop(k, None)
        if len(_AI_BRIEF_RATE_LIMIT) >= _AI_BRIEF_MAX_RL_KEYS:
            oldest_key = min(_AI_BRIEF_RATE_LIMIT, key=lambda k: _AI_BRIEF_RATE_LIMIT[k][-1])
            _AI_BRIEF_RATE_LIMIT.pop(oldest_key, None)
    _AI_BRIEF_RATE_LIMIT[bucket_key] = timestamps


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@app.get("/api/health", tags=["System"])
async def health_check() -> dict[str, Any]:
    """Return AlphaDesk server health, ML model status, and integration readiness."""
    meta = _MODEL_STATE.get("metadata") or {}
    return {
        "status": "ok",
        "app": APP_NAME,
        "domain": APP_DOMAIN,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "model": {
            "loaded": _MODEL_STATE.get("model") is not None,
            "name": meta.get("model_name"),
            "version": meta.get("version"),
            "trained_at": meta.get("trained_at"),
            "feature_count": meta.get("feature_count", len(FEATURE_COLUMNS)),
            "high_confidence_threshold": meta.get("high_confidence_threshold"),
            "metrics": meta.get("metrics"),
        },
        "supabase": {
            "configured": bool(SUPABASE_URL and SUPABASE_ANON_KEY),
            "admin_configured": bool(SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY),
        },
        "groq": {
            "configured": bool(GROQ_API_KEY),
            "model": GROQ_MODEL,
        },
        "universe_size": len(US_STOCK_UNIVERSE),
        "sectors": get_sectors(),
    }


@app.get("/api/stocks", tags=["Market Intelligence"])
async def list_stocks(
    signal: str | None = Query(default=None, description="Filter by signal label (e.g. STRONG BUY)"),
    sector: str | None = Query(default=None, description="Filter by sector"),
    search: str | None = Query(default=None, description="Search by ticker or company name"),
    min_score: int | None = Query(default=None, ge=0, le=100, description="Minimum confluence score"),
    sort_by: Literal[
        "confluence_score", "ml_bullish_prob", "change_percent", "market_cap", "ticker"
    ] = Query(default="confluence_score"),
    order: Literal["asc", "desc"] = Query(default="desc"),
    limit: int = Query(default=150, ge=1, le=200),
) -> dict[str, Any]:
    """List analyzed stocks from Supabase with filtering, search, and sorting."""
    rows: list[dict[str, Any]] = []
    source = "supabase"

    client = _get_supabase_client(admin=False)
    if client is not None:
        try:
            query = client.table("stocks").select("*")
            if signal:
                query = query.eq("signal_label", signal.upper().strip())
            if sector:
                query = query.ilike("sector", f"%{sector.strip()}%")
            if min_score is not None:
                query = query.gte("confluence_score", min_score)
            if search:
                needle = search.strip()
                query = query.or_(f"ticker.ilike.%{needle}%,company_name.ilike.%{needle}%")
            query = query.order(sort_by, desc=(order == "desc")).limit(limit)
            response = query.execute()
            rows = list(response.data or [])
        except Exception as exc:
            logger.warning("Supabase stocks query failed (%s); falling back to universe metadata.", exc)
            rows = []

    if not rows and not any([signal, sector, search, min_score is not None]):
        # Graceful fallback before initial sync_to_supabase.py run
        source = "universe_fallback"
        rows = [
            {
                **item,
                "current_price": None,
                "change_percent": None,
                "volume": None,
                "market_cap": None,
                "confluence_score": None,
                "ml_bullish_prob": None,
                "signal_label": None,
                "support_level": None,
                "resistance_level": None,
                "pivot_point": None,
                "indicators_json": {},
                "executive_summary": (
                    f"{item['company_name']} ({item['ticker']}) is tracked in the AlphaDesk "
                    "universe. Run sync_to_supabase.py to populate live quantitative signals."
                ),
                "updated_at": None,
            }
            for item in US_STOCK_UNIVERSE[:limit]
        ]

    return {
        "source": source,
        "count": len(rows),
        "sectors": get_sectors(),
        "data": rows,
    }


@app.get("/api/stock/{ticker}", tags=["Market Intelligence"])
async def get_stock_detail(
    ticker: str,
    period: Literal["1d", "1mo", "3mo", "6mo", "1y", "2y"] = Query(default="1y"),
    refresh: bool = Query(default=False, description="Bypass 5-minute cache"),
) -> dict[str, Any]:
    """Return full live quantitative analysis for a single US stock ticker."""
    normalized = _normalize_ticker(ticker)
    cache_key = f"{normalized}:{period}"
    now = time.monotonic()

    if not refresh and cache_key in _STOCK_CACHE:
        cached_at, payload = _STOCK_CACHE[cache_key]
        if now - cached_at < _CACHE_TTL_SECONDS:
            return {**payload, "cached": True}

    analysis = _build_live_stock_analysis(normalized, period=period)
    _STOCK_CACHE[cache_key] = (now, analysis)
    return {**analysis, "cached": False}


def _verify_admin_access(authorization: str | None) -> Any:
    """Authenticate an admin via Supabase Session JWT (`Authorization: Bearer <token>`).

    Verifies the token with Supabase Auth and confirms the caller holds
    `role in ('admin', 'super_admin')` in `public.profiles` (or is the permanent
    owner account). Returns a `service_role` Supabase client.
    """
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization Bearer token. Please sign in.",
        )

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Empty Bearer access token.",
        )

    admin_client = _get_supabase_client(admin=True)
    if admin_client is None or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="SUPABASE_SERVICE_ROLE_KEY must be configured on the backend for admin operations.",
        )

    # Check bounded 60-second in-memory JWT verification cache
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now_mono = time.monotonic()
    cached = _ADMIN_JWT_CACHE.get(token_hash)
    if cached is not None:
        cached_at, (_uid, cached_email, cached_role) = cached
        if (now_mono - cached_at) < _ADMIN_JWT_TTL_SECONDS:
            if cached_email == OWNER_SUPER_ADMIN_EMAIL or cached_role in {"admin", "super_admin"}:
                return admin_client
        else:
            _ADMIN_JWT_CACHE.pop(token_hash, None)

    # Verify JWT directly with Supabase Auth
    try:
        user_resp = admin_client.auth.get_user(token)
        auth_user = getattr(user_resp, "user", None)
    except Exception as exc:
        logger.warning("Supabase JWT verification failed: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired Supabase session token.",
        ) from exc

    if auth_user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired Supabase session token.",
        )

    user_id = str(getattr(auth_user, "id", "") or "").strip()
    user_email = str(getattr(auth_user, "email", "") or "").strip().lower()

    if user_email == OWNER_SUPER_ADMIN_EMAIL:
        if len(_ADMIN_JWT_CACHE) >= _ADMIN_JWT_MAX_ENTRIES:
            oldest_key = min(_ADMIN_JWT_CACHE, key=lambda k: _ADMIN_JWT_CACHE[k][0])
            _ADMIN_JWT_CACHE.pop(oldest_key, None)
        _ADMIN_JWT_CACHE[token_hash] = (now_mono, (user_id, user_email, "super_admin"))
        return admin_client

    prof_resp = (
        admin_client.table("profiles")
        .select("role,is_suspended")
        .eq("id", user_id)
        .limit(1)
        .execute()
    )
    if not prof_resp.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin profile not found.",
        )

    row = prof_resp.data[0]
    if row.get("is_suspended"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Suspended accounts cannot access admin operations.",
        )

    resolved_role = str(row.get("role") or "").lower()
    if resolved_role not in {"admin", "super_admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin or Super Admin role required.",
        )

    if len(_ADMIN_JWT_CACHE) >= _ADMIN_JWT_MAX_ENTRIES:
        oldest_key = min(_ADMIN_JWT_CACHE, key=lambda k: _ADMIN_JWT_CACHE[k][0])
        _ADMIN_JWT_CACHE.pop(oldest_key, None)
    _ADMIN_JWT_CACHE[token_hash] = (now_mono, (user_id, user_email, resolved_role))
    return admin_client


@app.get("/api/admin/bootstrap", tags=["Admin / ML"])
async def admin_bootstrap(
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    """Return users, coupons, settings, model_runs, and active alerts in one parallelized call."""
    admin_client = _verify_admin_access(authorization)

    def _fetch_users() -> list[dict[str, Any]]:
        r = (
            admin_client.table("profiles")
            .select(
                "id,email,full_name,role,is_pro,pro_expires_at,is_suspended,"
                "daily_analyses_count,daily_analyses_date,subscription_status,"
                "paddle_customer_id,created_at,updated_at"
            )
            .order("created_at", desc=True)
            .execute()
        )
        return list(r.data or [])

    def _fetch_coupons() -> list[dict[str, Any]]:
        r = admin_client.table("coupons").select("*").order("created_at", desc=True).execute()
        return list(r.data or [])

    def _fetch_settings() -> list[dict[str, Any]]:
        r = admin_client.table("platform_settings").select("*").order("key").execute()
        return list(r.data or [])

    def _fetch_runs() -> list[dict[str, Any]]:
        r = (
            admin_client.table("model_runs")
            .select("*")
            .order("trained_at", desc=True)
            .limit(25)
            .execute()
        )
        return list(r.data or [])

    def _fetch_active_alerts_count() -> int:
        r = (
            admin_client.table("price_alerts")
            .select("id", count="exact", head=True)
            .eq("is_triggered", False)
            .execute()
        )
        return int(r.count or 0)

    with ThreadPoolExecutor(max_workers=5) as pool:
        f_users = pool.submit(_fetch_users)
        f_coupons = pool.submit(_fetch_coupons)
        f_settings = pool.submit(_fetch_settings)
        f_runs = pool.submit(_fetch_runs)
        f_alerts = pool.submit(_fetch_active_alerts_count)

        return {
            "users": f_users.result(),
            "coupons": f_coupons.result(),
            "settings": f_settings.result(),
            "model_runs": f_runs.result(),
            "active_alerts_count": f_alerts.result(),
        }


def _fetch_target_profile(admin_client: Any, user_id: str) -> dict[str, Any]:
    resp = admin_client.table("profiles").select("*").eq("id", user_id).execute()
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User profile not found.")
    return resp.data[0]


def _is_owner_email(email: str | None) -> bool:
    return bool(email and email.strip().lower() == OWNER_SUPER_ADMIN_EMAIL)


@app.get("/api/settings", tags=["System"])
async def get_public_settings() -> dict[str, Any]:
    """Return non-sensitive platform configuration (daily quota limit, price, etc.)."""
    defaults = {
        "free_daily_analysis_limit": "3",
        "pro_monthly_price": "19",
        "paddle_price_id": PADDLE_PRICE_ID,
        "maintenance_mode": "false",
        "support_email": "contact@mukisoft.tech",
    }
    client = _get_supabase_client(admin=False)
    rows: list[dict[str, Any]] = []
    if client is not None:
        try:
            resp = client.table("platform_settings").select("*").order("key").execute()
            rows = list(resp.data or [])
            for row in rows:
                defaults[row["key"]] = row["value"]
        except Exception as exc:
            logger.warning("Could not read platform_settings (%s); using defaults.", exc)
    return {"settings": defaults, "rows": rows}


@app.post("/api/quota/consume", tags=["System"])
async def consume_daily_analysis_quota(
    payload: QuotaConsumeRequest | None = None,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    """Atomically check and increment the authenticated user's daily analysis quota."""
    _ = payload  # user_id in request body is intentionally ignored (anti-IDOR)
    admin_client, auth_user_id, auth_email = _verify_authenticated_user(authorization)

    # Read configured free daily limit
    limit = 3
    try:
        s_resp = (
            admin_client.table("platform_settings")
            .select("value")
            .eq("key", "free_daily_analysis_limit")
            .execute()
        )
        if s_resp.data:
            limit = max(0, int(str(s_resp.data[0]["value"]).strip()))
    except Exception:
        pass

    profile = _fetch_target_profile(admin_client, auth_user_id)
    email = profile.get("email") or auth_email
    role = profile.get("role") or "user"
    if _is_owner_email(email) or role in {"admin", "super_admin"}:
        return {"persisted": True, "allowed": True, "unlimited": True, "count": 0, "limit": limit}

    # Check active non-expired Pro entitlement
    is_pro = bool(profile.get("is_pro"))
    exp_raw = profile.get("pro_expires_at")
    if is_pro and exp_raw:
        try:
            exp_dt = datetime.fromisoformat(str(exp_raw).replace("Z", "+00:00"))
            if exp_dt < datetime.now(timezone.utc):
                is_pro = False
        except ValueError:
            pass
    if is_pro:
        return {"persisted": True, "allowed": True, "unlimited": True, "count": 0, "limit": limit}

    today_str = date.today().isoformat()
    last_date = str(profile.get("daily_analyses_date") or "")
    current_count = int(profile.get("daily_analyses_count") or 0) if last_date == today_str else 0

    if current_count >= limit:
        return {
            "persisted": True,
            "allowed": False,
            "unlimited": False,
            "count": current_count,
            "limit": limit,
        }

    new_count = current_count + 1
    admin_client.table("profiles").update(
        {
            "daily_analyses_count": new_count,
            "daily_analyses_date": today_str,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
    ).eq("id", auth_user_id).execute()

    return {
        "persisted": True,
        "allowed": True,
        "unlimited": False,
        "count": new_count,
        "limit": limit,
    }


@app.get("/api/admin/users", tags=["Admin / ML"])
async def admin_list_users(
    search: str | None = Query(default=None),
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    """List registered user profiles using service_role."""
    admin_client = _verify_admin_access(authorization)
    query = admin_client.table("profiles").select(
        "id,email,full_name,role,is_pro,pro_expires_at,is_suspended,daily_analyses_count,daily_analyses_date,subscription_status,paddle_customer_id,created_at,updated_at"
    )
    if search and search.strip():
        needle = search.strip()
        query = query.or_(f"email.ilike.%{needle}%,full_name.ilike.%{needle}%")
    resp = query.order("created_at", desc=True).execute()
    return {"count": len(resp.data or []), "data": resp.data or []}


@app.patch("/api/admin/users/{user_id}/pro", tags=["Admin / ML"])
async def admin_toggle_user_pro(
    user_id: str,
    payload: ToggleProRequest,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    """Grant, extend, or revoke a user's Pro / Trial entitlement via service_role."""
    admin_client = _verify_admin_access(authorization)
    _fetch_target_profile(admin_client, user_id)

    now = datetime.now(timezone.utc)
    expires_at: str | None = None
    if payload.is_pro:
        if payload.pro_expires_at:
            expires_at = payload.pro_expires_at
        elif payload.days is not None:
            expires_at = (now + timedelta(days=payload.days)).isoformat()
        else:
            expires_at = None  # Lifetime Pro

    sub_status = payload.subscription_status or ("active" if payload.is_pro else "inactive")
    update_body: dict[str, Any] = {
        "is_pro": payload.is_pro,
        "pro_expires_at": expires_at if payload.is_pro else None,
        "subscription_status": sub_status,
        "updated_at": now.isoformat(),
    }
    resp = admin_client.table("profiles").update(update_body).eq("id", user_id).execute()
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User profile not found.")
    return {"updated": True, "profile": resp.data[0]}


@app.patch("/api/admin/users/{user_id}/role", tags=["Admin / ML"])
async def admin_update_user_role(
    user_id: str,
    payload: UpdateRoleRequest,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    """Update a user's platform role (`user`, `admin`, `super_admin`)."""
    admin_client = _verify_admin_access(authorization)
    target = _fetch_target_profile(admin_client, user_id)
    if _is_owner_email(target.get("email")) and payload.role != "super_admin":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The permanent owner account cannot be demoted from super_admin.",
        )

    resp = (
        admin_client.table("profiles")
        .update({"role": payload.role, "updated_at": datetime.now(timezone.utc).isoformat()})
        .eq("id", user_id)
        .execute()
    )
    return {"updated": True, "profile": resp.data[0]}


@app.patch("/api/admin/users/{user_id}/suspend", tags=["Admin / ML"])
async def admin_suspend_user(
    user_id: str,
    payload: SuspendUserRequest,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    """Suspend or unsuspend a user account."""
    admin_client = _verify_admin_access(authorization)
    target = _fetch_target_profile(admin_client, user_id)
    if _is_owner_email(target.get("email")) and payload.is_suspended:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The permanent owner account cannot be suspended.",
        )

    new_status = "suspended" if payload.is_suspended else ("active" if target.get("is_pro") else "inactive")
    resp = (
        admin_client.table("profiles")
        .update(
            {
                "is_suspended": payload.is_suspended,
                "subscription_status": new_status,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        .eq("id", user_id)
        .execute()
    )
    return {"updated": True, "profile": resp.data[0]}


@app.delete("/api/admin/users/{user_id}", tags=["Admin / ML"])
async def admin_delete_user(
    user_id: str,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    """Delete a user account (profile + auth.users record when permitted)."""
    admin_client = _verify_admin_access(authorization)
    target = _fetch_target_profile(admin_client, user_id)
    if _is_owner_email(target.get("email")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The permanent owner account cannot be deleted.",
        )

    try:
        admin_client.auth.admin.delete_user(user_id)
    except Exception as exc:
        logger.warning("auth.admin.delete_user fallback to profile delete (%s)", exc)
        admin_client.table("profiles").delete().eq("id", user_id).execute()

    return {"deleted": True, "id": user_id}


# --- Promo Coupons CRUD ---


@app.get("/api/admin/coupons", tags=["Admin / Coupons"])
async def admin_list_coupons(
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    admin_client = _verify_admin_access(authorization)
    resp = admin_client.table("coupons").select("*").order("created_at", desc=True).execute()
    return {"count": len(resp.data or []), "data": resp.data or []}


def _paddle_api_base() -> str:
    return "https://sandbox-api.paddle.com" if PADDLE_ENV == "sandbox" else "https://api.paddle.com"


def _paddle_headers() -> dict[str, str]:
    return {
        "Authorization": f"Bearer {PADDLE_API_KEY}",
        "Content-Type": "application/json",
    }


async def _paddle_find_discount_by_code(code: str) -> dict[str, Any] | None:
    """Look up an existing Paddle discount object by exact promo code (active or archived)."""
    if not PADDLE_API_KEY:
        return None
    clean = code.strip().upper()
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            for query_params in (
                {"code": clean},
                {"code": clean, "status": "archived"},
            ):
                resp = await client.get(
                    f"{_paddle_api_base()}/discounts",
                    headers=_paddle_headers(),
                    params=query_params,
                )
                if resp.status_code != 200:
                    logger.warning(
                        "Paddle discount lookup failed for %s (%s, HTTP %s)",
                        clean,
                        query_params,
                        resp.status_code,
                    )
                    continue
                items = resp.json().get("data") or []
                for item in items:
                    if str(item.get("code") or "").strip().upper() == clean:
                        return item
    except Exception as exc:
        logger.warning("Paddle discount lookup exception for %s: %s", clean, exc)
    return None


async def _paddle_archive_discount(
    code: str,
    discount_id: str | None = None,
) -> tuple[bool, str]:
    """Archive a Paddle discount AND rename its code so the original code is freed for reuse."""
    if not PADDLE_API_KEY:
        return False, "PADDLE_API_KEY not configured."

    clean = code.strip().upper()
    target_id = discount_id
    existing_status: str | None = None
    if not target_id:
        existing = await _paddle_find_discount_by_code(clean)
        if existing:
            target_id = str(existing["id"])
            existing_status = str(existing.get("status") or "").lower()
    if not target_id:
        return False, f"Discount {clean} not found in Paddle."
    if existing_status == "archived":
        return True, f"Discount {clean} is already archived in Paddle ({target_id})."

    # Paddle discount codes allow alphanumeric characters only (no underscores)
    # and archived entities are immutable — rename BEFORE/WITH archiving.
    archived_code = f"{clean[:10]}ARC{int(time.time())}"
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.patch(
                f"{_paddle_api_base()}/discounts/{target_id}",
                headers=_paddle_headers(),
                json={"status": "archived", "code": archived_code},
            )
        if resp.status_code in {200, 201}:
            logger.info(
                "Archived & freed Paddle discount %s (%s) -> %s",
                clean,
                target_id,
                archived_code,
            )
            return True, f"Archived {clean} in Paddle as {archived_code} (code freed for reuse)."
        detail = resp.text[:240]
        logger.warning("Paddle archive PATCH failed for %s (HTTP %s): %s", clean, resp.status_code, detail)
        return False, f"Paddle archive HTTP {resp.status_code}: {detail}"
    except Exception as exc:
        logger.warning("Paddle archive PATCH exception for %s: %s", clean, exc)
        return False, f"Paddle archive error: {exc}"


async def _paddle_update_discount_status(
    code: str,
    is_active: bool,
    discount_percent: int | None = None,
    max_uses: int | None = None,
    expires_at: str | None = None,
) -> tuple[bool, str]:
    """Activate/update or archive (freeing the code) an existing Paddle discount."""
    if not PADDLE_API_KEY:
        return False, "PADDLE_API_KEY not configured."

    clean = code.strip().upper()
    existing = await _paddle_find_discount_by_code(clean)
    if not existing:
        if is_active and discount_percent is not None:
            return await _paddle_create_discount(clean, discount_percent, max_uses, expires_at)
        return False, f"Discount {clean} not found in Paddle."

    discount_id = str(existing["id"])
    if not is_active:
        return await _paddle_archive_discount(clean, discount_id=discount_id)

    patch_body: dict[str, Any] = {"status": "active"}
    if discount_percent is not None:
        patch_body["amount"] = str(int(discount_percent))
        patch_body["type"] = "percentage"
    if max_uses is not None and max_uses > 0:
        patch_body["usage_limit"] = int(max_uses)
    if expires_at is not None:
        patch_body["expires_at"] = expires_at

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.patch(
                f"{_paddle_api_base()}/discounts/{discount_id}",
                headers=_paddle_headers(),
                json=patch_body,
            )
        if resp.status_code in {200, 201}:
            logger.info("Updated Paddle discount %s (%s) -> status=active", clean, discount_id)
            return True, f"Updated active Paddle discount {clean} ({discount_id})."
        detail = resp.text[:240]
        logger.warning("Paddle discount PATCH failed for %s (HTTP %s): %s", clean, resp.status_code, detail)
        return False, f"Paddle PATCH HTTP {resp.status_code}: {detail}"
    except Exception as exc:
        logger.warning("Paddle discount PATCH exception for %s: %s", clean, exc)
        return False, f"Paddle PATCH error: {exc}"


def _get_active_paddle_price_id(admin_client: Any) -> str:
    """Resolve current active Paddle price ID from platform_settings, else env var."""
    try:
        r = (
            admin_client.table("platform_settings")
            .select("value")
            .eq("key", "paddle_price_id")
            .limit(1)
            .execute()
        )
        if r.data and str(r.data[0].get("value") or "").strip():
            return str(r.data[0]["value"]).strip()
    except Exception:
        pass
    return PADDLE_PRICE_ID


async def _paddle_create_monthly_price(price_usd: float) -> tuple[bool, str | None, str]:
    """Create a new monthly recurring USD price on the AlphaDesk Pro Paddle product."""
    if not PADDLE_API_KEY:
        return (
            False,
            None,
            "PADDLE_API_KEY not configured — update Paddle price manually.",
        )

    cents = int(round(price_usd * 100))
    if cents <= 0:
        return False, None, "Price must be greater than $0."

    label_price = f"{int(price_usd)}" if price_usd == int(price_usd) else f"{price_usd:.2f}"
    body = {
        "product_id": PADDLE_PRODUCT_ID,
        "description": f"AlphaDesk Pro Monthly (${label_price})",
        "unit_price": {
            "amount": str(cents),
            "currency_code": "USD",
        },
        "billing_cycle": {
            "interval": "month",
            "frequency": 1,
        },
        "tax_mode": "account_setting",
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                f"{_paddle_api_base()}/prices",
                headers=_paddle_headers(),
                json=body,
            )
        if resp.status_code in {200, 201}:
            price_id = str((resp.json().get("data") or {}).get("id") or "").strip()
            logger.info("Created Paddle monthly price %s ($%s/mo).", price_id, label_price)
            return True, price_id, f"Synced new Paddle Checkout price: ${label_price}/mo ({price_id})."
        detail = resp.text[:240]
        logger.warning("Paddle POST /prices failed (HTTP %s): %s", resp.status_code, detail)
        return False, None, f"Paddle HTTP {resp.status_code}: {detail}"
    except Exception as exc:
        logger.warning("Paddle POST /prices exception: %s", exc)
        return False, None, f"Paddle price sync error: {exc}"


async def _paddle_create_discount(
    code: str,
    discount_percent: int,
    max_uses: int | None = None,
    expires_at: str | None = None,
    restrict_price_id: str | None = None,
) -> tuple[bool, str]:
    """Create a percentage discount in Paddle; frees archived duplicates automatically."""
    if not PADDLE_API_KEY:
        return (
            False,
            "PADDLE_API_KEY not set — create the matching code manually in Paddle → Catalog → Discounts.",
        )

    clean = code.strip().upper()
    existing = await _paddle_find_discount_by_code(clean)
    if existing:
        existing_status = str(existing.get("status") or "").lower()
        if existing_status == "active":
            # Active discount exists -> sync amount, usage_limit, expires_at cleanly
            return await _paddle_update_discount_status(
                code=clean,
                is_active=True,
                discount_percent=discount_percent,
                max_uses=max_uses,
                expires_at=expires_at,
            )
        # Already-archived entities are immutable in Paddle -> proceed directly to POST
        # (Paddle allows creating a new active discount once none with that code is active)

    paddle_payload: dict[str, Any] = {
        "description": f"AlphaDesk Promo {clean}",
        "type": "percentage",
        "amount": str(int(discount_percent)),
        "code": clean,
        "status": "active",
        "enabled_for_checkout": True,
        "recur": False,
    }
    if max_uses is not None and max_uses > 0:
        paddle_payload["usage_limit"] = int(max_uses)
    if expires_at:
        paddle_payload["expires_at"] = expires_at
    effective_price_id = (restrict_price_id or PADDLE_PRICE_ID or "").strip()
    if effective_price_id:
        paddle_payload["restrict_to"] = [effective_price_id]

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                f"{_paddle_api_base()}/discounts",
                headers=_paddle_headers(),
                json=paddle_payload,
            )
        if resp.status_code in {200, 201}:
            created_id = (resp.json().get("data") or {}).get("id", "")
            logger.info("Created Paddle discount %s (%d%%, id=%s).", clean, discount_percent, created_id)
            return True, f"Synced {clean} ({discount_percent}% off) to Paddle ({created_id})."
        detail = resp.text[:240]
        logger.warning("Paddle discount POST failed for %s (HTTP %s): %s", clean, resp.status_code, detail)
        return False, f"Paddle HTTP {resp.status_code}: {detail}"
    except Exception as exc:
        logger.warning("Paddle discount POST exception for %s: %s", clean, exc)
        return False, f"Paddle sync error: {exc}"


@app.post("/api/admin/coupons", status_code=status.HTTP_201_CREATED, tags=["Admin / Coupons"])
async def admin_create_coupon(
    payload: CouponCreateRequest,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    admin_client = _verify_admin_access(authorization)
    clean_code = payload.code.strip().upper()
    body = {
        "code": clean_code,
        "discount_percent": payload.discount_percent,
        "max_uses": payload.max_uses,
        "expires_at": payload.expires_at or None,
        "is_active": payload.is_active,
    }
    resp = admin_client.table("coupons").insert(body).execute()
    active_price_id = _get_active_paddle_price_id(admin_client)
    paddle_synced, paddle_message = await _paddle_create_discount(
        code=clean_code,
        discount_percent=payload.discount_percent,
        max_uses=payload.max_uses,
        expires_at=payload.expires_at or None,
        restrict_price_id=active_price_id,
    )
    return {
        "created": True,
        "coupon": resp.data[0],
        "paddle_synced": paddle_synced,
        "paddle_message": paddle_message,
    }


@app.patch("/api/admin/coupons/{coupon_id}", tags=["Admin / Coupons"])
async def admin_update_coupon(
    coupon_id: str,
    payload: CouponUpdateRequest,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    admin_client = _verify_admin_access(authorization)
    prev_resp = admin_client.table("coupons").select("*").eq("id", coupon_id).limit(1).execute()
    if not prev_resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Coupon not found.")
    prev = prev_resp.data[0]

    updates = payload.model_dump(exclude_unset=True)
    if "code" in updates and updates["code"] is not None:
        updates["code"] = updates["code"].strip().upper()
    resp = admin_client.table("coupons").update(updates).eq("id", coupon_id).execute()
    updated_row = resp.data[0]

    paddle_synced, paddle_message = await _paddle_update_discount_status(
        code=str(updated_row.get("code") or prev.get("code") or ""),
        is_active=bool(updated_row.get("is_active", True)),
        discount_percent=int(updated_row["discount_percent"]) if updated_row.get("discount_percent") else None,
        max_uses=int(updated_row["max_uses"]) if updated_row.get("max_uses") else None,
        expires_at=updated_row.get("expires_at"),
    )
    return {
        "updated": True,
        "coupon": updated_row,
        "paddle_synced": paddle_synced,
        "paddle_message": paddle_message,
    }


@app.delete("/api/admin/coupons/{coupon_id}", tags=["Admin / Coupons"])
async def admin_delete_coupon(
    coupon_id: str,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    admin_client = _verify_admin_access(authorization)
    prev_resp = admin_client.table("coupons").select("code").eq("id", coupon_id).limit(1).execute()
    code_to_archive = str(prev_resp.data[0]["code"]) if prev_resp.data else ""
    admin_client.table("coupons").delete().eq("id", coupon_id).execute()

    paddle_synced, paddle_message = (
        await _paddle_archive_discount(code_to_archive)
        if code_to_archive
        else (False, "Coupon deleted locally.")
    )
    return {
        "deleted": True,
        "id": coupon_id,
        "paddle_synced": paddle_synced,
        "paddle_message": paddle_message,
    }


# --- Platform Settings CRUD ---


@app.get("/api/admin/settings", tags=["Admin / Settings"])
async def admin_list_settings(
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    admin_client = _verify_admin_access(authorization)
    resp = admin_client.table("platform_settings").select("*").order("key").execute()
    return {"count": len(resp.data or []), "data": resp.data or []}


@app.put("/api/admin/settings/{key}", tags=["Admin / Settings"])
async def admin_upsert_setting(
    key: str,
    payload: SettingUpsertRequest,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    admin_client = _verify_admin_access(authorization)
    clean_key = key.strip().lower().replace(" ", "_")
    if not clean_key:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Setting key is required.")
    body = {
        "key": clean_key,
        "value": payload.value,
        "description": payload.description,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    resp = admin_client.table("platform_settings").upsert(body, on_conflict="key").execute()
    saved_setting = resp.data[0]

    paddle_synced = False
    new_price_id: str | None = None
    paddle_message: str | None = None

    if clean_key == "pro_monthly_price" and PADDLE_API_KEY:
        try:
            price_usd = float(str(payload.value).strip().replace("$", ""))
            paddle_synced, new_price_id, paddle_message = await _paddle_create_monthly_price(price_usd)
            if paddle_synced and new_price_id:
                admin_client.table("platform_settings").upsert(
                    {
                        "key": "paddle_price_id",
                        "value": new_price_id,
                        "description": f"Active Paddle Checkout price ID (synced from pro_monthly_price=${price_usd:g})",
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    },
                    on_conflict="key",
                ).execute()
        except ValueError:
            paddle_message = f"Invalid numeric pro_monthly_price value: {payload.value}"

    return {
        "saved": True,
        "setting": saved_setting,
        "paddle_synced": paddle_synced,
        "paddle_price_id": new_price_id,
        "paddle_message": paddle_message,
    }


@app.delete("/api/admin/settings/{key}", tags=["Admin / Settings"])
async def admin_delete_setting(
    key: str,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    admin_client = _verify_admin_access(authorization)
    admin_client.table("platform_settings").delete().eq("key", key.strip()).execute()
    return {"deleted": True, "key": key.strip()}


@app.post("/api/ml/retrain", status_code=status.HTTP_202_ACCEPTED, tags=["Admin / ML"])
async def trigger_ml_retrain(
    payload: RetrainRequest,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    """Admin trigger skeleton for kicking off an XGBoost retraining job.

    In production, enqueue `backend.ml.train_model.train()` on a dedicated
    worker (Celery / Cloud Run Job / GitHub Actions workflow) and reload the
    artifact upon completion.
    """
    _verify_admin_access(authorization)

    job_id = f"retrain-{int(time.time())}"
    logger.info(
        "ML retrain trigger accepted (skeleton): job_id=%s years=%d horizon=%d target_pct=%.4f",
        job_id,
        payload.years,
        payload.horizon,
        payload.target_pct,
    )
    return {
        "status": "accepted",
        "job_id": job_id,
        "mode": "skeleton",
        "auth_enforced": True,
        "params": payload.model_dump(),
        "message": (
            "Retrain trigger received. Wire this endpoint to a background worker "
            "calling `backend.ml.train_model.train(...)` and `sync_to_supabase.sync_stocks()`."
        ),
        "queued_at": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/api/webhooks/paddle", tags=["Billing"])
async def paddle_webhook(
    request: Request,
    paddle_signature: str | None = Header(default=None, alias="Paddle-Signature"),
) -> dict[str, Any]:
    """Production Paddle Billing v2 webhook handler to sync `public.profiles.is_pro`.

    Verifies HMAC-SHA256 `Paddle-Signature` (`ts=...;h1=...`) when
    `PADDLE_WEBHOOK_SECRET` is configured in backend/.env.
    """
    raw_body = await request.body()
    if not _verify_paddle_signature(raw_body, paddle_signature, PADDLE_WEBHOOK_SECRET):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Paddle webhook signature.",
        )

    try:
        event = json.loads(raw_body.decode("utf-8"))
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Malformed JSON webhook body: {exc}",
        ) from exc

    event_id = str(event.get("event_id") or "").strip()
    now_mono = time.monotonic()
    if event_id:
        seen_at = _PROCESSED_PADDLE_EVENTS.get(event_id)
        if seen_at is not None and (now_mono - seen_at) < _PROCESSED_PADDLE_TTL_SECONDS:
            logger.info("Skipping duplicate Paddle webhook event_id=%s.", event_id)
            return {
                "received": True,
                "duplicate": True,
                "event_id": event_id,
                "signature_verified": True,
                "profile_updated": False,
            }

    event_type = str(event.get("event_type", "")).strip()
    data = event.get("data") or {}
    custom_data = data.get("custom_data") or {}
    customer_obj = data.get("customer") or {}

    user_id = str(custom_data.get("user_id") or "").strip() or None
    email = (
        str(custom_data.get("email") or customer_obj.get("email") or "").strip().lower()
        or None
    )
    customer_id = str(data.get("customer_id") or customer_obj.get("id") or "").strip() or None
    subscription_id = (
        str(data.get("subscription_id") or "").strip()
        or (str(data.get("id") or "").strip() if event_type.startswith("subscription.") else "")
        or None
    )
    coupon_code = str(custom_data.get("coupon_code") or "").strip().upper() or None
    raw_status = str(data.get("status", "")).lower().strip()

    # Map Paddle Billing v2 events -> AlphaDesk entitlement state
    active_events = {
        "subscription.activated",
        "subscription.created",
        "subscription.resumed",
        "transaction.completed",
    }
    inactive_events = {
        "subscription.canceled",
        "subscription.paused",
    }

    is_pro: bool | None = None
    sub_status: str | None = None
    computed_expires_at: str | None = None

    def _resolve_period_end() -> str:
        for bp_key in ("current_billing_period", "billing_period"):
            bp = data.get(bp_key) or {}
            ends_at = str(bp.get("ends_at") or "").strip()
            if ends_at:
                try:
                    parsed_dt = datetime.fromisoformat(ends_at.replace("Z", "+00:00"))
                    return parsed_dt.astimezone(timezone.utc).isoformat()
                except ValueError:
                    pass
        return (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()

    if event_type in active_events:
        is_pro = True
        sub_status = "trialing" if raw_status == "trialing" else "active"
        computed_expires_at = _resolve_period_end()
    elif event_type == "subscription.past_due" or raw_status == "past_due":
        is_pro = False
        sub_status = "past_due"
    elif event_type in inactive_events or raw_status in {"canceled", "paused"}:
        is_pro = False
        sub_status = "canceled" if ("cancel" in event_type or raw_status == "canceled") else "paused"
    elif event_type == "subscription.updated":
        if raw_status in {"active", "trialing"}:
            is_pro = True
            sub_status = raw_status
            computed_expires_at = _resolve_period_end()
        elif raw_status in {"canceled", "paused", "past_due"}:
            is_pro = False
            sub_status = raw_status
    elif event_type in {"adjustment.created", "adjustment.updated"}:
        adj_action = str(data.get("action") or "").lower().strip()
        adj_status = str(data.get("status") or "").lower().strip()
        if adj_action in {"refund", "chargeback"} and adj_status not in {"rejected", "reversed"}:
            is_pro = False
            sub_status = "past_due" if adj_action == "chargeback" else "canceled"

    updated = False
    matched_identifier = user_id or email or customer_id or subscription_id

    if is_pro is not None and matched_identifier:
        admin_client = _get_supabase_client(admin=True)
        if admin_client is not None and SUPABASE_SERVICE_ROLE_KEY:
            try:
                # Resolve existing profile (by user_id -> email -> paddle_customer_id -> paddle_subscription_id)
                profile_row: dict[str, Any] | None = None
                if user_id:
                    r = admin_client.table("profiles").select("id,email,role").eq("id", user_id).execute()
                    profile_row = r.data[0] if r.data else None
                if profile_row is None and email:
                    r = admin_client.table("profiles").select("id,email,role").ilike("email", email).execute()
                    profile_row = r.data[0] if r.data else None
                if profile_row is None and customer_id:
                    r = (
                        admin_client.table("profiles")
                        .select("id,email,role")
                        .eq("paddle_customer_id", customer_id)
                        .execute()
                    )
                    profile_row = r.data[0] if r.data else None
                if profile_row is None and subscription_id:
                    r = (
                        admin_client.table("profiles")
                        .select("id,email,role")
                        .eq("paddle_subscription_id", subscription_id)
                        .execute()
                    )
                    profile_row = r.data[0] if r.data else None

                if profile_row is not None:
                    target_email = profile_row.get("email")
                    update_payload: dict[str, Any] = {
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                    if customer_id:
                        update_payload["paddle_customer_id"] = customer_id
                    if subscription_id:
                        update_payload["paddle_subscription_id"] = subscription_id

                    # Protect permanent super_admin owner from accidental webhook downgrade
                    if _is_owner_email(target_email) and not is_pro:
                        logger.info(
                            "Ignoring Paddle downgrade on permanent super_admin %s (%s).",
                            target_email,
                            event_type,
                        )
                    else:
                        update_payload["is_pro"] = is_pro
                        if sub_status:
                            update_payload["subscription_status"] = sub_status
                        if is_pro and computed_expires_at:
                            update_payload["pro_expires_at"] = computed_expires_at

                    admin_client.table("profiles").update(update_payload).eq(
                        "id", profile_row["id"]
                    ).execute()
                    updated = True
                    logger.info(
                        "Paddle webhook %s updated profile %s (is_pro=%s, status=%s).",
                        event_type,
                        profile_row["id"],
                        is_pro,
                        sub_status,
                    )

                    # Increment promo coupon usage count on successful conversion
                    if is_pro and coupon_code and event_type in {"subscription.activated", "transaction.completed"}:
                        try:
                            c_resp = (
                                admin_client.table("coupons")
                                .select("id,used_count")
                                .eq("code", coupon_code)
                                .execute()
                            )
                            if c_resp.data:
                                c_row = c_resp.data[0]
                                admin_client.table("coupons").update(
                                    {"used_count": int(c_row.get("used_count") or 0) + 1}
                                ).eq("id", c_row["id"]).execute()
                        except Exception as c_exc:
                            logger.warning("Failed to increment coupon %s usage: %s", coupon_code, c_exc)
                else:
                    logger.warning(
                        "Paddle webhook %s could not match profile (%s).",
                        event_type,
                        matched_identifier,
                    )
            except Exception as exc:
                logger.exception("Failed to apply Paddle webhook update: %s", exc)
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail="Database error while processing Paddle webhook.",
                ) from exc
        else:
            logger.warning(
                "Paddle webhook %s received, but SUPABASE_SERVICE_ROLE_KEY is not configured.",
                event_type,
            )

    if event_id:
        if len(_PROCESSED_PADDLE_EVENTS) >= _PROCESSED_PADDLE_MAX_ENTRIES:
            cutoff = now_mono - _PROCESSED_PADDLE_TTL_SECONDS
            expired = [k for k, ts in _PROCESSED_PADDLE_EVENTS.items() if ts <= cutoff]
            for k in expired[:200]:
                _PROCESSED_PADDLE_EVENTS.pop(k, None)
            if len(_PROCESSED_PADDLE_EVENTS) >= _PROCESSED_PADDLE_MAX_ENTRIES:
                oldest_ev = min(_PROCESSED_PADDLE_EVENTS, key=lambda k: _PROCESSED_PADDLE_EVENTS[k])
                _PROCESSED_PADDLE_EVENTS.pop(oldest_ev, None)
        _PROCESSED_PADDLE_EVENTS[event_id] = now_mono

    return {
        "received": True,
        "duplicate": False,
        "event_id": event_id or None,
        "event_type": event_type,
        "signature_verified": bool(PADDLE_WEBHOOK_SECRET),
        "profile_updated": updated,
        "matched": matched_identifier,
        "is_pro": is_pro,
        "subscription_status": sub_status,
        "pro_expires_at": computed_expires_at,
    }


# ---------------------------------------------------------------------------
# Authenticated User Subscription & Auto-Renewal Management (Paddle API)
# ---------------------------------------------------------------------------


def _verify_authenticated_user(authorization: str | None) -> tuple[Any, str, str]:
    """Verify Supabase Bearer JWT and return (service_role_client, user_id, email)."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Authorization Bearer token. Please sign in.",
        )
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Empty Bearer token.",
        )
    admin_client = _get_supabase_client(admin=True)
    if admin_client is None or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="SUPABASE_SERVICE_ROLE_KEY is not configured on the backend.",
        )
    try:
        user_resp = admin_client.auth.get_user(token)
        auth_user = getattr(user_resp, "user", None)
    except Exception as exc:
        logger.warning("User JWT verification failed: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired Supabase session token.",
        ) from exc
    if auth_user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired Supabase session token.",
        )
    return (
        admin_client,
        str(getattr(auth_user, "id", "") or "").strip(),
        str(getattr(auth_user, "email", "") or "").strip().lower(),
    )


@app.get("/api/subscription/status", tags=["Billing"])
async def get_subscription_status(
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    """Fetch live Paddle subscription status, next billing date, and auto-renew state."""
    admin_client, user_id, _ = _verify_authenticated_user(authorization)
    prof = _fetch_target_profile(admin_client, user_id)
    sub_id = str(prof.get("paddle_subscription_id") or "").strip()
    local_status = str(prof.get("subscription_status") or "inactive")

    if not sub_id:
        return {
            "has_subscription": False,
            "subscription_id": None,
            "status": local_status,
            "next_billed_at": None,
            "auto_renew": False,
        }

    if not PADDLE_API_KEY:
        return {
            "has_subscription": True,
            "subscription_id": sub_id,
            "status": local_status,
            "next_billed_at": None,
            "auto_renew": local_status in {"active", "trialing"},
        }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(
                f"{_paddle_api_base()}/subscriptions/{sub_id}",
                headers=_paddle_headers(),
            )
        if resp.status_code != 200:
            logger.warning("Paddle GET subscription %s failed (HTTP %s): %s", sub_id, resp.status_code, resp.text[:220])
            return {
                "has_subscription": True,
                "subscription_id": sub_id,
                "status": local_status,
                "next_billed_at": None,
                "auto_renew": local_status in {"active", "trialing"},
            }
        sub = resp.json().get("data") or {}
        sub_status = str(sub.get("status") or local_status)
        scheduled_change = sub.get("scheduled_change") or {}
        scheduled_action = str(scheduled_change.get("action") or "").lower()
        current_period = sub.get("current_billing_period") or {}
        next_billed_at = sub.get("next_billed_at") or current_period.get("ends_at")
        auto_renew = sub_status in {"active", "trialing"} and scheduled_action != "cancel"

        return {
            "has_subscription": True,
            "subscription_id": sub_id,
            "status": sub_status,
            "next_billed_at": next_billed_at,
            "auto_renew": auto_renew,
        }
    except Exception as exc:
        logger.warning("Paddle GET subscription exception for %s: %s", sub_id, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not fetch subscription details from Paddle.",
        ) from exc


@app.post("/api/subscription/toggle-auto-renew", tags=["Billing"])
async def toggle_subscription_auto_renew(
    payload: ToggleAutoRenewRequest,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    """Turn monthly Paddle auto-renewal OFF (cancel at period end) or ON (resume)."""
    admin_client, user_id, _ = _verify_authenticated_user(authorization)
    prof = _fetch_target_profile(admin_client, user_id)
    sub_id = str(prof.get("paddle_subscription_id") or "").strip()

    if not sub_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active Paddle subscription is linked to your account.",
        )
    if not PADDLE_API_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Paddle API key is not configured on the backend.",
        )

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            if not payload.auto_renew:
                resp = await client.post(
                    f"{_paddle_api_base()}/subscriptions/{sub_id}/cancel",
                    headers=_paddle_headers(),
                    json={"effective_from": "next_billing_period"},
                )
            else:
                resp = await client.patch(
                    f"{_paddle_api_base()}/subscriptions/{sub_id}",
                    headers=_paddle_headers(),
                    json={"scheduled_change": None},
                )

        if resp.status_code not in {200, 201}:
            logger.warning(
                "Paddle auto-renew toggle (%s) failed for %s (HTTP %s): %s",
                payload.auto_renew,
                sub_id,
                resp.status_code,
                resp.text[:260],
            )
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Paddle could not update auto-renewal (HTTP {resp.status_code}).",
            )

        sub = resp.json().get("data") or {}
        sub_status = str(sub.get("status") or prof.get("subscription_status") or "active")
        scheduled_change = sub.get("scheduled_change") or {}
        scheduled_action = str(scheduled_change.get("action") or "").lower()
        current_period = sub.get("current_billing_period") or {}
        next_billed_at = sub.get("next_billed_at") or current_period.get("ends_at")
        auto_renew_now = sub_status in {"active", "trialing"} and scheduled_action != "cancel"

        message = (
            "Auto-renewal resumed. Your AlphaDesk Pro plan will renew monthly via Paddle."
            if auto_renew_now
            else "Auto-renewal turned off. You will keep full Pro access until the end of your current billing period."
        )
        return {
            "status": sub_status,
            "auto_renew": auto_renew_now,
            "next_billed_at": next_billed_at,
            "message": message,
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Paddle auto-renew toggle exception for %s: %s", sub_id, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to communicate with Paddle Billing API.",
        ) from exc


# ---------------------------------------------------------------------------
# Watchlist Auto-Upsert Toggle (prevents FK errors for any US ticker)
# ---------------------------------------------------------------------------


@app.post("/api/watchlist/toggle", tags=["Market Intelligence"])
async def toggle_watchlist_item(
    payload: WatchlistToggleRequest,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    """Toggle a ticker inside the authenticated user's watchlist, auto-upserting public.stocks if missing."""
    admin_client, auth_user_id, _ = _verify_authenticated_user(authorization)
    ticker = _normalize_ticker(payload.ticker)

    try:
        existing = (
            admin_client.table("watchlists")
            .select("id")
            .eq("user_id", auth_user_id)
            .eq("ticker", ticker)
            .execute()
        )
        if existing.data:
            admin_client.table("watchlists").delete().eq("user_id", auth_user_id).eq(
                "ticker", ticker
            ).execute()
            return {
                "saved": False,
                "ticker": ticker,
                "message": f"Removed {ticker} from your watchlist.",
            }

        # Ensure ticker exists in public.stocks to satisfy FK constraint
        stock_check = (
            admin_client.table("stocks").select("ticker").eq("ticker", ticker).execute()
        )
        if not stock_check.data:
            analysis = _build_live_stock_analysis(ticker, period="1y")
            stock_row = {
                "ticker": analysis["ticker"],
                "company_name": analysis["company_name"],
                "sector": analysis["sector"],
                "industry": analysis["industry"],
                "current_price": analysis["current_price"],
                "change_percent": analysis["change_percent"],
                "volume": analysis["volume"],
                "market_cap": analysis["market_cap"],
                "confluence_score": analysis["confluence_score"],
                "ml_bullish_prob": analysis["ml_bullish_prob"],
                "signal_label": analysis["signal_label"],
                "support_level": analysis["support_level"],
                "resistance_level": analysis["resistance_level"],
                "pivot_point": analysis["pivot_point"],
                "indicators_json": {
                    **analysis["indicators"],
                    "confluence_breakdown": analysis["confluence_breakdown"],
                },
                "executive_summary": analysis["executive_summary"],
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
            admin_client.table("stocks").upsert(stock_row, on_conflict="ticker").execute()
            logger.info("Auto-upserted missing ticker %s into public.stocks for watchlist.", ticker)

        admin_client.table("watchlists").insert(
            {"user_id": auth_user_id, "ticker": ticker}
        ).execute()
        return {
            "saved": True,
            "ticker": ticker,
            "message": f"{ticker} saved to your AlphaDesk watchlist.",
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Watchlist toggle failed for %s: %s", ticker, exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Could not update watchlist for {ticker}: {exc}",
        ) from exc


# ---------------------------------------------------------------------------
# Groq AI Real-Time Verdict Endpoint
# ---------------------------------------------------------------------------

_ALLOWED_VERDICTS = {
    "STRONG BUY",
    "BUY",
    "HOLD / WAIT",
    "SELL",
    "STRONG SELL",
}


def _build_deterministic_ai_fallback(analysis: dict[str, Any]) -> dict[str, Any]:
    """Structured fallback verdict when Groq API is unavailable or unconfigured."""
    sig = str(analysis.get("signal_label") or "HOLD").upper()
    verdict = "HOLD / WAIT" if sig == "HOLD" else sig
    price = float(analysis["current_price"])
    s1 = float(analysis["levels"]["support_s1"])
    s2 = float(analysis["levels"]["support_s2"])
    r1 = float(analysis["levels"]["resistance_r1"])
    r2 = float(analysis["levels"]["resistance_r2"])
    pivot = float(analysis["levels"]["pivot_point"])

    entry_low = min(s1, price) if s1 < price else price * 0.985
    entry_high = min(pivot, price) if pivot < price * 1.01 else price
    if entry_high < entry_low:
        entry_low, entry_high = entry_high, entry_low

    if verdict in {"STRONG BUY", "BUY"}:
        headline = f"Constructive trend setup — watch pullback entries near ${s1:,.2f} (S1) toward ${r1:,.2f} (R1)."
        stop = s1 if s1 < price else price * 0.96
    elif verdict in {"SELL", "STRONG SELL"}:
        headline = f"Defensive structure below key averages — watch resistance rejection near ${r1:,.2f} (R1)."
        stop = r1 if r1 > price else price * 1.04
    else:
        headline = f"Balanced range near Pivot ${pivot:,.2f} — wait for decisive break beyond ${r1:,.2f} or ${s1:,.2f}."
        stop = s2 if s2 < price else price * 0.96

    return {
        "ticker": analysis["ticker"],
        "verdict": verdict,
        "action_headline": headline,
        "entry_zone": f"${entry_low:,.2f} – ${entry_high:,.2f}",
        "stop_loss": f"${stop:,.2f}",
        "target_1": f"${r1:,.2f}",
        "target_2": f"${r2:,.2f}",
        "ai_summary": analysis["executive_summary"],
        "risk_note": (
            "Elevated volatility or macro shocks can invalidate technical levels rapidly. "
            "For educational and analytical purposes only — not financial advice."
        ),
        "source": "deterministic_fallback",
        "model": GROQ_MODEL,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/api/stock/{ticker}/ai-brief", tags=["AI Intelligence"])
async def generate_stock_ai_brief(
    ticker: str,
    request: Request,
    refresh: bool = Query(default=False, description="Bypass 15-minute AI brief cache"),
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict[str, Any]:
    """Generate a real-time structured institutional verdict using Groq AI (rate-limited)."""
    normalized = _normalize_ticker(ticker)
    client_ip = _extract_client_ip(request)
    _check_rate_limit(f"ai:ip:{client_ip}", max_requests=12, window_seconds=60)

    # Require authenticated active entitlement (Pro, Admin, or Free within quota) to bypass cache
    if refresh:
        admin_client, auth_user_id, auth_email = _verify_authenticated_user(authorization)
        _check_rate_limit(f"ai:refresh:{auth_user_id}", max_requests=5, window_seconds=60)
        profile = _fetch_target_profile(admin_client, auth_user_id)
        if profile.get("is_suspended"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account suspended.",
            )
        role = profile.get("role") or "user"
        is_privileged = _is_owner_email(profile.get("email") or auth_email) or role in {"admin", "super_admin"}
        if not is_privileged:
            is_pro = bool(profile.get("is_pro"))
            exp_raw = profile.get("pro_expires_at")
            if is_pro and exp_raw:
                try:
                    exp_dt = datetime.fromisoformat(str(exp_raw).replace("Z", "+00:00"))
                    if exp_dt < datetime.now(timezone.utc):
                        is_pro = False
                except ValueError:
                    pass
            if not is_pro:
                limit = 3
                try:
                    s_resp = (
                        admin_client.table("platform_settings")
                        .select("value")
                        .eq("key", "free_daily_analysis_limit")
                        .execute()
                    )
                    if s_resp.data:
                        limit = max(0, int(str(s_resp.data[0]["value"]).strip()))
                except Exception:
                    pass
                today_str = date.today().isoformat()
                last_date = str(profile.get("daily_analyses_date") or "")
                used = int(profile.get("daily_analyses_count") or 0) if last_date == today_str else 0
                if used > limit:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Daily free quota exceeded. Upgrade to AlphaDesk Pro for live AI refreshes.",
                    )
    elif authorization and authorization.lower().startswith("bearer "):
        # Also apply a lightweight per-user bucket when signed in
        _check_rate_limit(
            f"ai:tok:{hashlib.sha256(authorization.encode('utf-8')).hexdigest()[:16]}",
            max_requests=12,
            window_seconds=60,
        )

    now = time.monotonic()

    if not refresh and normalized in _AI_BRIEF_CACHE:
        cached_at, cached_payload = _AI_BRIEF_CACHE[normalized]
        if now - cached_at < _AI_BRIEF_TTL_SECONDS:
            return {**cached_payload, "cached": True}

    analysis = _build_live_stock_analysis(normalized, period="1y")
    if not GROQ_API_KEY:
        fallback = _build_deterministic_ai_fallback(analysis)
        _AI_BRIEF_CACHE[normalized] = (now, fallback)
        return {**fallback, "cached": False}

    ind = analysis["indicators"]
    lvl = analysis["levels"]
    quant_signal = str(analysis.get("signal_label") or "HOLD").upper().strip()
    authoritative_verdict = "HOLD / WAIT" if quant_signal == "HOLD" else quant_signal
    ml_prob_pct = (
        f"{analysis['ml_bullish_prob'] * 100:.1f}%"
        if analysis.get("ml_bullish_prob") is not None
        else "N/A"
    )

    system_prompt = (
        "You are a senior quantitative equity strategist at an institutional research desk. "
        "Respond ONLY with a valid JSON object using exactly these keys: "
        f'"verdict" (MUST be EXACTLY "{authoritative_verdict}" to match the authoritative quantitative signal badge), '
        '"action_headline" (max 14 words, crisp actionable level to watch aligned with the authoritative verdict), '
        '"entry_zone" (formatted USD range string like "$132.50 – $135.20"), '
        '"stop_loss" (formatted USD price string like "$129.80"), '
        '"target_1" (formatted USD price string matching Resistance R1 or logical level), '
        '"target_2" (formatted USD price string matching Resistance R2 or logical level), '
        '"ai_summary" (3 to 4 concise institutional sentences citing actual indicators and levels, consistent with the verdict), '
        '"risk_note" (1 concise risk caveat noting any low volume or low ML breakout odds if applicable, ending with "For educational purposes only — not financial advice."). '
        "Stay objective, data-driven, and never contradict the authoritative verdict."
    )

    user_prompt = (
        f"Ticker: {analysis['ticker']} ({analysis['company_name']})\n"
        f"Sector: {analysis['sector']} | Industry: {analysis['industry']}\n"
        f"Authoritative Base Verdict (quant_signal): {authoritative_verdict}\n"
        f"Spot Price: ${analysis['current_price']:,.2f} | 1D Change: {analysis['change_percent']:+.2f}%\n"
        f"Confluence Score: {analysis['confluence_score']}/100 | Quantitative Signal: {quant_signal}\n"
        f"ML 5-Day +3% Breakout Probability: {ml_prob_pct}\n"
        f"RSI(14): {ind.get('rsi_14', 0):.1f} | MACD: {ind.get('macd', 0):.3f} | "
        f"Signal: {ind.get('macd_signal', 0):.3f} | Hist: {ind.get('macd_hist', 0):+.3f}\n"
        f"ADX(14): {ind.get('adx_14', 0):.1f} | ATR(14): ${ind.get('atr_14', 0):.2f} | "
        f"Volume Ratio: {ind.get('volume_ratio', 1):.2f}x\n"
        f"EMA20: ${ind.get('ema_20', 0):.2f} | EMA50: ${ind.get('ema_50', 0):.2f} | EMA200: ${ind.get('ema_200', 0):.2f}\n"
        f"Key Floor Levels -> Support S2: ${lvl['support_s2']:.2f} | Support S1: ${lvl['support_s1']:.2f} | "
        f"Pivot: ${lvl['pivot_point']:.2f} | Resistance R1: ${lvl['resistance_r1']:.2f} | Resistance R2: ${lvl['resistance_r2']:.2f}\n"
        "Generate the structured institutional verdict JSON using the exact authoritative verdict."
    )

    candidate_models = list(
        dict.fromkeys([GROQ_MODEL, "qwen/qwen3.8-27b", "openai/gpt-oss-20b", "openai/gpt-oss-120b"])
    )

    try:
        raw_content: str | None = None
        used_model = GROQ_MODEL
        async with httpx.AsyncClient(timeout=25.0) as client:
            for model_id in candidate_models:
                resp = await client.post(
                    "https://api.groq.com/openai/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {GROQ_API_KEY}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": model_id,
                        "temperature": 0.25,
                        "max_tokens": 600,
                        "response_format": {"type": "json_object"},
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                    },
                )
                if resp.status_code == 200:
                    body = resp.json()
                    raw_content = body["choices"][0]["message"]["content"]
                    used_model = model_id
                    break
                logger.warning(
                    "Groq model %s returned HTTP %s: %s",
                    model_id,
                    resp.status_code,
                    resp.text[:220],
                )
                if resp.status_code not in {400, 404}:
                    break

        if not raw_content:
            fallback = _build_deterministic_ai_fallback(analysis)
            return {**fallback, "cached": False}

        parsed = json.loads(raw_content)

        # Enforce authoritative quantitative signal consistency across Screener, AI card & PDF/PNG
        verdict_raw = authoritative_verdict if authoritative_verdict in _ALLOWED_VERDICTS else "HOLD / WAIT"

        result = {
            "ticker": analysis["ticker"],
            "verdict": verdict_raw,
            "action_headline": str(parsed.get("action_headline") or "").strip(),
            "entry_zone": str(parsed.get("entry_zone") or f"${lvl['support_s1']:,.2f} – ${analysis['current_price']:,.2f}"),
            "stop_loss": str(parsed.get("stop_loss") or f"${lvl['support_s1']:,.2f}"),
            "target_1": str(parsed.get("target_1") or f"${lvl['resistance_r1']:,.2f}"),
            "target_2": str(parsed.get("target_2") or f"${lvl['resistance_r2']:,.2f}"),
            "ai_summary": str(parsed.get("ai_summary") or analysis["executive_summary"]).strip(),
            "risk_note": str(
                parsed.get("risk_note")
                or "For educational and analytical purposes only — not financial advice."
            ).strip(),
            "source": "groq",
            "model": used_model,
            "generated_at": datetime.now(timezone.utc).isoformat(),
        }
        _AI_BRIEF_CACHE[normalized] = (now, result)
        return {**result, "cached": False}
    except Exception as exc:
        logger.warning("Groq AI brief failed for %s (%s); using deterministic fallback.", normalized, exc)
        fallback = _build_deterministic_ai_fallback(analysis)
        return {**fallback, "cached": False}
