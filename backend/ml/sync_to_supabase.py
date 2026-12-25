"""AlphaDesk Supabase Sync Job — Score top 100 US stocks & upsert to public.stocks.

Loads the trained calibrated ensemble (backend/ml/models/alphadesk_xgb.pkl),
fetches recent daily OHLCV data for the universe plus SPY/QQQ macro benchmarks,
computes all 20 indicators, lag/momentum + regime features, Confluence Score,
ML 5-day breakout probability, signal label, S/R levels, pivot point, and
executive summary, then upserts into Supabase `stocks` and logs a summary row
to `public.model_runs`. Also prunes stale model_runs (>30) and orphaned stocks.

Usage:
  python -m backend.ml.sync_to_supabase --skip-model-run --batch-size 25
  python -m backend.ml.sync_to_supabase --tickers AAPL,NVDA,MSFT --dry-run
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import yfinance as yf
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parents[2]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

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
from backend.ml.universe import get_stock_meta, get_tickers

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("alphadesk.sync")

ENV_PATH = Path(__file__).resolve().parents[1] / ".env"
MODEL_DIR = Path(__file__).resolve().parent / "models"
MODEL_PATH = MODEL_DIR / "alphadesk_xgb.pkl"
FEATURES_PATH = MODEL_DIR / "features.json"


def load_model_bundle() -> tuple[Any | None, list[str], dict[str, Any]]:
    """Load trained model, ordered feature list, and metadata if present."""
    if not MODEL_PATH.exists():
        logger.warning(
            "Model file not found at %s. Proceeding with Confluence scores only. "
            "Run `python -m backend.ml.train_model` first for ML probabilities.",
            MODEL_PATH,
        )
        return None, FEATURE_COLUMNS, {}

    meta: dict[str, Any] = {}
    features = FEATURE_COLUMNS
    if FEATURES_PATH.exists():
        meta = json.loads(FEATURES_PATH.read_text(encoding="utf-8"))
        features = list(meta.get("features") or FEATURE_COLUMNS)

    model = joblib.load(MODEL_PATH)
    logger.info(
        "Loaded model %s v%s (%d features).",
        meta.get("model_name", MODEL_PATH.name),
        meta.get("version", "1.0.0"),
        len(features),
    )
    return model, features, meta


def _fetch_market_cap(ticker: str) -> float | None:
    try:
        fast = yf.Ticker(ticker).fast_info
        mcap = getattr(fast, "market_cap", None)
        if mcap is None and isinstance(fast, dict):
            mcap = fast.get("marketCap") or fast.get("market_cap")
        if mcap is not None and np.isfinite(float(mcap)) and float(mcap) > 0:
            return round(float(mcap), 2)
    except Exception:
        pass
    return None


def analyze_single_stock(
    ticker: str,
    model: Any | None,
    feature_columns: list[str],
    raw_df: pd.DataFrame | None = None,
    regime_frame: pd.DataFrame | None = None,
) -> dict[str, Any]:
    """Compute a Supabase-ready stock analysis record for a single ticker."""
    meta = get_stock_meta(ticker) or {
        "ticker": ticker.upper(),
        "company_name": ticker.upper(),
        "sector": "Unknown",
        "industry": "Unknown",
    }

    if raw_df is None or raw_df.empty:
        raw_df = yf.Ticker(meta["ticker"]).history(period="2y", interval="1d", auto_adjust=True)
    if raw_df is None or len(raw_df) < 210:
        raise ValueError(
            f"Insufficient price history for {meta['ticker']} ({0 if raw_df is None else len(raw_df)} bars)."
        )

    ind_df = compute_indicators(raw_df)
    if regime_frame is not None and not regime_frame.empty:
        ind_df = attach_market_regime_features(ind_df, regime_frame)

    latest = ind_df.iloc[-1]
    prev = ind_df.iloc[-2] if len(ind_df) >= 2 else latest

    current_price = round(float(latest["Close"]), 4)
    prev_close = float(prev["Close"]) if float(prev["Close"]) > 0 else current_price
    change_percent = round(((current_price - prev_close) / prev_close) * 100.0, 4)
    volume = int(round(float(latest["Volume"]))) if np.isfinite(float(latest["Volume"])) else 0

    indicators = extract_latest_indicators(ind_df)
    confluence_score, breakdown = compute_confluence_score(ind_df)
    indicators_payload: dict[str, Any] = {
        **indicators,
        "confluence_breakdown": breakdown,
    }

    ml_bullish_prob: float | None = None
    if model is not None:
        missing = [c for c in feature_columns if c not in ind_df.columns]
        if missing:
            raise ValueError(f"Model expects missing feature columns: {missing}")
        feat_row = ind_df.iloc[[-1]][feature_columns].replace([np.inf, -np.inf], np.nan).fillna(0.0)
        prob = float(model.predict_proba(feat_row)[0, 1])
        ml_bullish_prob = round(max(0.0, min(1.0, prob)), 4)

    signal_label = classify_signal(
        confluence_score,
        ml_bullish_prob,
        indicators=indicators,
        current_price=current_price,
    )
    summary = build_executive_summary(
        ticker=meta["ticker"],
        company_name=meta["company_name"],
        current_price=current_price,
        change_percent=change_percent,
        indicators=indicators,
        confluence_score=confluence_score,
        signal_label=signal_label,
        ml_bullish_prob=ml_bullish_prob,
    )

    return {
        "ticker": meta["ticker"],
        "company_name": meta["company_name"],
        "sector": meta["sector"],
        "industry": meta["industry"],
        "current_price": current_price,
        "change_percent": change_percent,
        "volume": volume,
        "market_cap": _fetch_market_cap(meta["ticker"]),
        "confluence_score": confluence_score,
        "ml_bullish_prob": ml_bullish_prob,
        "signal_label": signal_label,
        "support_level": round(indicators["support_s1"], 4),
        "resistance_level": round(indicators["resistance_r1"], 4),
        "pivot_point": round(indicators["pivot_point"], 4),
        "indicators_json": indicators_payload,
        "executive_summary": summary,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }


def _record_model_run(client: Any, model_meta: dict[str, Any], synced_count: int) -> None:
    """Insert a summary row into public.model_runs reflecting the model used for sync."""
    if not model_meta:
        logger.info("No features.json metadata found; skipping public.model_runs insert.")
        return

    metrics = model_meta.get("metrics") or {}
    payload = {
        "model_name": str(model_meta.get("model_name") or "AlphaDesk-Calibrated-Ensemble"),
        "version": str(model_meta.get("version") or "2.0.0"),
        "accuracy": metrics.get("accuracy"),
        "precision_score": metrics.get("high_confidence_precision", metrics.get("precision")),
        "recall_score": metrics.get("recall"),
        "roc_auc": metrics.get("roc_auc"),
        "samples_count": int(model_meta.get("samples_count") or synced_count),
        "trained_at": model_meta.get("trained_at") or datetime.now(timezone.utc).isoformat(),
    }
    try:
        client.table("model_runs").insert(payload).execute()
        logger.info(
            "Inserted model run summary (%s v%s) into public.model_runs.",
            payload["model_name"],
            payload["version"],
        )
    except Exception as exc:
        logger.warning("Failed to insert into public.model_runs: %s", exc)


def _cleanup_stale_rows(client: Any, valid_tickers: set[str], keep_model_runs: int = 30) -> tuple[int, int]:
    """Keep Supabase storage lean: retain latest `keep_model_runs` and prune orphaned stocks."""
    pruned_runs = 0
    pruned_stocks = 0

    # 1. Prune public.model_runs older than the latest N runs
    try:
        mr_resp = (
            client.table("model_runs")
            .select("id,trained_at")
            .order("trained_at", desc=True)
            .execute()
        )
        mr_rows = list(mr_resp.data or [])
        stale_ids = [row["id"] for row in mr_rows[keep_model_runs:] if row.get("id")]
        for start in range(0, len(stale_ids), 50):
            batch = stale_ids[start : start + 50]
            client.table("model_runs").delete().in_("id", batch).execute()
            pruned_runs += len(batch)
    except Exception as exc:
        logger.warning("Could not prune stale model_runs: %s", exc)

    # 2. Prune orphaned tickers in public.stocks (never remove watchlisted/alerted tickers)
    protected_tickers: set[str] = set()
    try:
        wl_resp = client.table("watchlists").select("ticker").execute()
        for row in wl_resp.data or []:
            if row.get("ticker"):
                protected_tickers.add(str(row["ticker"]).upper().strip())
    except Exception as exc:
        logger.warning("Could not inspect watchlists before stock cleanup (%s); skipping orphan cleanup.", exc)
        logger.info("Cleanup summary: pruned %d old model_runs, 0 orphaned stocks.", pruned_runs)
        return pruned_runs, pruned_stocks

    try:
        al_resp = client.table("price_alerts").select("ticker").execute()
        for row in al_resp.data or []:
            if row.get("ticker"):
                protected_tickers.add(str(row["ticker"]).upper().strip())
    except Exception as exc:
        logger.warning("Could not inspect price_alerts before stock cleanup (%s); skipping orphan cleanup.", exc)
        logger.info("Cleanup summary: pruned %d old model_runs, 0 orphaned stocks.", pruned_runs)
        return pruned_runs, pruned_stocks

    try:
        st_resp = client.table("stocks").select("ticker").execute()
        all_db_tickers = [str(row["ticker"]).upper().strip() for row in (st_resp.data or []) if row.get("ticker")]
        orphan_tickers = [
            t for t in all_db_tickers if t not in valid_tickers and t not in protected_tickers
        ]
        for start in range(0, len(orphan_tickers), 50):
            batch = orphan_tickers[start : start + 50]
            client.table("stocks").delete().in_("ticker", batch).execute()
            pruned_stocks += len(batch)
    except Exception as exc:
        logger.warning("Could not prune orphaned stocks: %s", exc)

    logger.info(
        "Cleanup summary: pruned %d old model_runs (kept latest %d), %d orphaned stocks (protected %d user-referenced tickers).",
        pruned_runs,
        keep_model_runs,
        pruned_stocks,
        len(protected_tickers),
    )
    return pruned_runs, pruned_stocks


def sync_stocks(
    tickers: list[str] | None = None,
    batch_size: int = 25,
    dry_run: bool = False,
    skip_model_run: bool = False,
) -> list[dict[str, Any]]:
    """Score the requested universe and upsert results into Supabase public.stocks."""
    load_dotenv(ENV_PATH)
    target_tickers = [t.upper().strip().replace(".", "-") for t in (tickers or get_tickers())]

    model, feature_columns, model_meta = load_model_bundle()

    download_symbols = list(dict.fromkeys([*target_tickers, "SPY", "QQQ"]))
    logger.info("Downloading 2y daily OHLCV for %d symbols (incl. SPY/QQQ)...", len(download_symbols))
    raw = yf.download(
        tickers=download_symbols,
        period="2y",
        interval="1d",
        auto_adjust=True,
        group_by="ticker",
        threads=True,
        progress=False,
    )

    is_multi = isinstance(raw.columns, pd.MultiIndex) if raw is not None and not raw.empty else False
    top_levels = set(raw.columns.get_level_values(0)) if is_multi else set()

    def _slice(sym: str) -> pd.DataFrame | None:
        if raw is None or raw.empty:
            return None
        if sym in top_levels:
            return raw[sym].dropna(how="all").copy()
        return None

    regime_frame = build_benchmark_regime_frame(_slice("SPY"), _slice("QQQ"))
    if not regime_frame.empty:
        logger.info("Macro regime frame aligned through %s.", regime_frame.index.max().strftime("%Y-%m-%d"))

    records: list[dict[str, Any]] = []
    errors: list[str] = []

    for ticker in target_tickers:
        try:
            record = analyze_single_stock(
                ticker,
                model,
                feature_columns,
                raw_df=_slice(ticker),
                regime_frame=regime_frame,
            )
            records.append(record)
            prob_str = (
                f"{record['ml_bullish_prob'] * 100:.1f}%"
                if record["ml_bullish_prob"] is not None
                else "N/A"
            )
            logger.info(
                "%-6s | $%8.2f (%+5.2f%%) | Score %3d | ML %5s | %s",
                record["ticker"],
                record["current_price"],
                record["change_percent"],
                record["confluence_score"],
                prob_str,
                record["signal_label"],
            )
        except Exception as exc:
            logger.warning("Failed to analyze %s: %s", ticker, exc)
            errors.append(f"{ticker}: {exc}")

    logger.info("Scored %d/%d stocks (%d errors).", len(records), len(target_tickers), len(errors))

    if dry_run:
        logger.info("Dry-run enabled; skipping Supabase upsert.")
        return records

    if not records:
        logger.warning("No records to upsert.")
        return records

    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    service_key = (
        os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        or os.getenv("SUPABASE_KEY", "").strip()
    )
    anon_key = os.getenv("SUPABASE_ANON_KEY", "").strip()
    active_key = service_key or anon_key

    if not supabase_url or not active_key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in backend/.env.")

    if not service_key:
        logger.warning(
            "SUPABASE_SERVICE_ROLE_KEY is empty — falling back to SUPABASE_ANON_KEY. "
            "Upserts will fail under RLS unless service_role key is configured."
        )

    from supabase import create_client

    client = create_client(supabase_url, active_key)
    upserted_count = 0
    for start in range(0, len(records), batch_size):
        chunk = records[start : start + batch_size]
        client.table("stocks").upsert(chunk, on_conflict="ticker").execute()
        upserted_count += len(chunk)
        logger.info(
            "Upserted batch %d..%d to Supabase public.stocks.",
            start + 1,
            start + len(chunk),
        )

    if not skip_model_run:
        _record_model_run(client, model_meta, len(records))

    pruned_runs = 0
    pruned_stocks = 0
    if tickers is None and service_key:
        pruned_runs, pruned_stocks = _cleanup_stale_rows(
            client,
            valid_tickers=set(target_tickers),
            keep_model_runs=30,
        )

    logger.info(
        "Sync complete: %d rows upserted to public.stocks | %d old model_runs cleaned | %d orphaned stocks cleaned.",
        upserted_count,
        pruned_runs,
        pruned_stocks,
    )

    return records


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Sync AlphaDesk stock signals to Supabase.")
    parser.add_argument(
        "--tickers",
        type=str,
        default="",
        help="Comma-separated ticker subset (defaults to all 100 universe stocks)",
    )
    parser.add_argument("--batch-size", type=int, default=25, help="Supabase upsert batch size")
    parser.add_argument("--dry-run", action="store_true", help="Compute signals without writing to DB")
    parser.add_argument(
        "--skip-model-run",
        action="store_true",
        help="Skip inserting a summary row into public.model_runs",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    ticker_list = [t for t in args.tickers.split(",") if t.strip()] if args.tickers else None
    sync_stocks(
        tickers=ticker_list,
        batch_size=args.batch_size,
        dry_run=args.dry_run,
        skip_model_run=args.skip_model_run,
    )
