"""AlphaDesk ML Training Pipeline v2.0 — Regime-Aware Calibrated Ensemble.

Upgrades from v1.0:
  1. Market Regime Features: SPY trend (above SMA200), SPY RSI(14), QQQ 5d return,
     and 20d relative strength vs SPY (strictly backward-aligned, zero leakage).
  2. Multi-day Lag & Momentum Features: 1d, 3d, 5d, 10d ROC + distance from 20d high.
  3. Calibrated Soft-Voting Ensemble: XGBoost + HistGradientBoosting (plus LightGBM
     automatically if installed), Platt-calibrated on a chronological held-out slice.
  4. High-Confidence Precision Threshold: evaluates >= 0.58 / top-decile precision
     and prints an explicit Before (v1.0 XGB 20-feat) vs After (v2.0 Ensemble 29-feat)
     comparison on identical out-of-fold dates.

Outputs:
  - backend/ml/models/alphadesk_xgb.pkl
  - backend/ml/models/features.json

Usage:
  python -m backend.ml.train_model
  python -m backend.ml.train_model --years 5 --horizon 5 --target-pct 0.03 --log-run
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
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import (
    accuracy_score,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import TimeSeriesSplit
from xgboost import XGBClassifier

ROOT_DIR = Path(__file__).resolve().parents[2]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.ml.ensemble import AlphaDeskCalibratedEnsemble
from backend.ml.indicators import (
    EXTENDED_FEATURE_COLUMNS,
    FEATURE_COLUMNS,
    attach_market_regime_features,
    build_benchmark_regime_frame,
    compute_indicators,
)
from backend.ml.universe import get_tickers

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("alphadesk.train")

MODEL_DIR = Path(__file__).resolve().parent / "models"
MODEL_PATH = MODEL_DIR / "alphadesk_xgb.pkl"
FEATURES_PATH = MODEL_DIR / "features.json"
ENV_PATH = Path(__file__).resolve().parents[1] / ".env"

MODEL_NAME = "AlphaDesk-Calibrated-Ensemble"
MODEL_VERSION = "2.0.0"


def _detect_lightgbm() -> Any | None:
    try:
        from lightgbm import LGBMClassifier  # type: ignore

        return LGBMClassifier
    except Exception:
        return None


def compute_forward_target(
    close: pd.Series, horizon: int = 5, target_pct: float = 0.03
) -> pd.Series:
    """1 if max close in [t+1..t+horizon] >= close[t] * (1 + target_pct), else 0."""
    future_closes = pd.concat(
        [close.shift(-step) for step in range(1, horizon + 1)], axis=1
    )
    valid_window = future_closes.notna().all(axis=1)
    future_max = future_closes.max(axis=1)
    max_return = (future_max / close.replace(0.0, np.nan)) - 1.0
    target = (max_return >= target_pct).astype(float)
    return target.where(valid_window & max_return.notna(), np.nan)


def download_history(tickers: list[str], period: str = "5y") -> dict[str, pd.DataFrame]:
    """Download daily OHLCV history for tickers plus SPY & QQQ benchmarks."""
    all_symbols = list(dict.fromkeys([*tickers, "SPY", "QQQ"]))
    logger.info("Downloading %s daily OHLCV for %d symbols (including SPY/QQQ)...", period, len(all_symbols))
    raw = yf.download(
        tickers=all_symbols,
        period=period,
        interval="1d",
        auto_adjust=True,
        group_by="ticker",
        threads=True,
        progress=False,
    )

    datasets: dict[str, pd.DataFrame] = {}
    if raw is None or raw.empty:
        return datasets

    is_multi = isinstance(raw.columns, pd.MultiIndex)
    available_top = set(raw.columns.get_level_values(0)) if is_multi else set()
    for sym in all_symbols:
        if sym in available_top:
            sub = raw[sym].dropna(how="all")
            if not sub.empty:
                datasets[sym] = sub.copy()
        else:
            try:
                single = yf.Ticker(sym).history(period=period, interval="1d", auto_adjust=True)
                if single is not None and not single.empty:
                    datasets[sym] = single.copy()
            except Exception as exc:  # pragma: no cover
                logger.warning("Individual fetch failed for %s: %s", sym, exc)

    logger.info("Loaded history for %d/%d symbols.", len(datasets), len(all_symbols))
    return datasets


def build_training_panel(
    datasets: dict[str, pd.DataFrame],
    tickers: list[str],
    horizon: int = 5,
    target_pct: float = 0.03,
) -> pd.DataFrame:
    """Engineer all 29 features (20 core + 5 lag/momentum + 4 macro regime) without NaNs."""
    spy_raw = datasets.get("SPY")
    qqq_raw = datasets.get("QQQ")
    regime_frame = build_benchmark_regime_frame(spy_raw, qqq_raw)
    if regime_frame.empty:
        logger.warning("SPY benchmark history unavailable — regime features will use neutral defaults.")

    frames: list[pd.DataFrame] = []
    skipped = 0
    for ticker in tickers:
        raw_df = datasets.get(ticker)
        if raw_df is None or len(raw_df) < 230:
            skipped += 1
            continue
        try:
            ind_df = compute_indicators(raw_df)
            ind_df = attach_market_regime_features(ind_df, regime_frame)
            ind_df["target"] = compute_forward_target(
                ind_df["Close"], horizon=horizon, target_pct=target_pct
            )
            ind_df["ticker"] = ticker
            ind_df["date"] = pd.to_datetime(ind_df.index).tz_localize(None)
            cols = ["date", "ticker", *EXTENDED_FEATURE_COLUMNS, "target"]
            clean = ind_df[cols].replace([np.inf, -np.inf], np.nan).dropna()
            if not clean.empty:
                frames.append(clean)
        except Exception as exc:
            logger.warning("Feature engineering failed for %s: %s", ticker, exc)
            skipped += 1

    if not frames:
        raise RuntimeError("No valid training rows were generated.")

    panel = pd.concat(frames, ignore_index=True)
    panel = panel.sort_values(["date", "ticker"]).reset_index(drop=True)
    panel["target"] = panel["target"].astype(int)

    nan_count = int(panel[EXTENDED_FEATURE_COLUMNS].isna().sum().sum())
    if nan_count != 0:
        raise ValueError(f"Extended feature matrix contains {nan_count} NaNs.")

    logger.info(
        "Built clean v2.0 panel: %d rows | %d tickers | %d skipped | %s -> %s | positive rate: %.2f%%",
        len(panel),
        panel["ticker"].nunique(),
        skipped,
        panel["date"].min().strftime("%Y-%m-%d"),
        panel["date"].max().strftime("%Y-%m-%d"),
        panel["target"].mean() * 100.0,
    )
    return panel


def _make_xgb(random_state: int = 42) -> XGBClassifier:
    return XGBClassifier(
        n_estimators=420,
        max_depth=4,
        learning_rate=0.025,
        subsample=0.8,
        colsample_bytree=0.75,
        min_child_weight=25,
        gamma=0.15,
        reg_alpha=0.8,
        reg_lambda=3.0,
        objective="binary:logistic",
        eval_metric="logloss",
        tree_method="hist",
        random_state=random_state,
        n_jobs=-1,
    )


def _make_hgb(random_state: int = 42) -> HistGradientBoostingClassifier:
    return HistGradientBoostingClassifier(
        max_iter=350,
        max_depth=5,
        learning_rate=0.03,
        min_samples_leaf=40,
        l2_regularization=2.5,
        random_state=random_state,
    )


def _fit_calibrated_ensemble(
    X_train_full: pd.DataFrame,
    y_train_full: np.ndarray,
    train_dates_series: pd.Series,
    embargo_days: int = 5,
    random_state: int = 42,
) -> tuple[AlphaDeskCalibratedEnsemble, list[str]]:
    """Chronologically split train into base-fit (80%) + embargo + Platt calibration (20%)."""
    uniq_dates = np.array(sorted(train_dates_series.unique()))
    split_at = int(len(uniq_dates) * 0.8)

    use_cal = split_at > 20 and (len(uniq_dates) - split_at) > (embargo_days + 15)
    if use_cal:
        fit_dates = uniq_dates[: max(1, split_at - embargo_days)]
        cal_dates = uniq_dates[split_at:]
        fit_mask = train_dates_series.isin(fit_dates)
        cal_mask = train_dates_series.isin(cal_dates)
        X_fit, y_fit = X_train_full.loc[fit_mask], y_train_full[fit_mask.to_numpy()]
        X_cal, y_cal = X_train_full.loc[cal_mask], y_train_full[cal_mask.to_numpy()]
    else:
        X_fit, y_fit = X_train_full, y_train_full
        X_cal, y_cal = None, None

    xgb_model = _make_xgb(random_state=random_state)
    xgb_model.fit(X_fit, y_fit, verbose=False)

    hgb_model = _make_hgb(random_state=random_state + 100)
    hgb_model.fit(X_fit, y_fit)

    estimators: list[tuple[str, Any]] = [
        ("xgb", xgb_model),
        ("hgb", hgb_model),
    ]
    weights = [0.55, 0.45]

    lgbm_cls = _detect_lightgbm()
    if lgbm_cls is not None:
        lgbm_model = lgbm_cls(
            n_estimators=400,
            max_depth=4,
            learning_rate=0.025,
            subsample=0.8,
            colsample_bytree=0.75,
            min_child_samples=40,
            reg_alpha=0.8,
            reg_lambda=2.5,
            random_state=random_state + 200,
            verbose=-1,
        )
        lgbm_model.fit(X_fit, y_fit)
        estimators.append(("lgbm", lgbm_model))
        weights = [0.40, 0.30, 0.30]

    ensemble = AlphaDeskCalibratedEnsemble(estimators=estimators, weights=weights)
    if X_cal is not None and y_cal is not None and len(X_cal) > 0:
        ensemble.fit_calibrator(X_cal, y_cal)

    return ensemble, [name for name, _ in estimators]


def _find_high_confidence_threshold(
    y_true: np.ndarray, y_prob: np.ndarray
) -> tuple[float, dict[str, Any]]:
    """Select threshold maximizing high-confidence precision with >= 5% signal coverage."""
    min_signals = max(30, int(len(y_true) * 0.05))
    candidates = np.linspace(0.50, 0.72, 23)
    best_thresh = 0.58
    best_prec = -1.0
    best_cov = 0
    best_rec = 0.0

    for t in candidates:
        preds = (y_prob >= t).astype(int)
        count = int(preds.sum())
        if count < min_signals:
            continue
        prec = float(precision_score(y_true, preds, zero_division=0))
        rec = float(recall_score(y_true, preds, zero_division=0))
        if prec > best_prec:
            best_prec = prec
            best_thresh = float(round(t, 2))
            best_cov = count
            best_rec = rec

    # Fallback to top decile if fixed grid had insufficient signals
    if best_prec < 0:
        top_decile = float(np.quantile(y_prob, 0.90))
        preds = (y_prob >= top_decile).astype(int)
        best_thresh = round(max(0.50, top_decile), 2)
        best_prec = float(precision_score(y_true, preds, zero_division=0))
        best_rec = float(recall_score(y_true, preds, zero_division=0))
        best_cov = int(preds.sum())

    return best_thresh, {
        "threshold": best_thresh,
        "precision": round(best_prec, 4),
        "recall": round(best_rec, 4),
        "signals_count": best_cov,
        "coverage_pct": round((best_cov / len(y_true)) * 100.0, 2) if len(y_true) else 0.0,
    }


def _evaluate_oof_pair(
    panel: pd.DataFrame,
    n_splits: int = 5,
    embargo_days: int = 5,
) -> tuple[dict[str, Any], dict[str, Any], list[dict[str, Any]], list[str]]:
    """Compare v1.0 baseline (XGB 20-feat) vs v2.0 calibrated ensemble (29-feat) on identical dates."""
    unique_dates = np.array(sorted(panel["date"].unique()))
    tscv = TimeSeriesSplit(n_splits=n_splits)

    y_all_list: list[np.ndarray] = []
    base_prob_list: list[np.ndarray] = []
    ens_prob_list: list[np.ndarray] = []
    fold_metrics: list[dict[str, Any]] = []
    member_names: list[str] = []

    print("\n" + "=" * 84)
    print(f" AlphaDesk Strict TimeSeriesSplit CV ({n_splits} folds, {embargo_days}-day embargo)")
    print("=" * 84)

    for fold_idx, (train_date_idx, val_date_idx) in enumerate(tscv.split(unique_dates), start=1):
        if len(train_date_idx) <= embargo_days:
            continue

        train_dates = unique_dates[train_date_idx[:-embargo_days]]
        val_dates = unique_dates[val_date_idx]

        train_mask = panel["date"].isin(train_dates)
        val_mask = panel["date"].isin(val_dates)

        y_train = panel.loc[train_mask, "target"].to_numpy()
        y_val = panel.loc[val_mask, "target"].to_numpy()

        # Baseline v1.0: Single XGBoost on 20 core features
        base_model = _make_xgb(random_state=42 + fold_idx)
        base_model.fit(panel.loc[train_mask, FEATURE_COLUMNS], y_train, verbose=False)
        base_prob = base_model.predict_proba(panel.loc[val_mask, FEATURE_COLUMNS])[:, 1]

        # Upgraded v2.0: Calibrated Ensemble on 29 extended features
        ensemble, member_names = _fit_calibrated_ensemble(
            panel.loc[train_mask, EXTENDED_FEATURE_COLUMNS],
            y_train,
            panel.loc[train_mask, "date"],
            embargo_days=embargo_days,
            random_state=42 + fold_idx,
        )
        ens_prob = ensemble.predict_proba(panel.loc[val_mask, EXTENDED_FEATURE_COLUMNS])[:, 1]

        y_all_list.append(y_val)
        base_prob_list.append(base_prob)
        ens_prob_list.append(ens_prob)

        base_auc = float(roc_auc_score(y_val, base_prob)) if len(np.unique(y_val)) > 1 else 0.5
        ens_auc = float(roc_auc_score(y_val, ens_prob)) if len(np.unique(y_val)) > 1 else 0.5
        ens_pred = (ens_prob >= 0.5).astype(int)
        ens_acc = float(accuracy_score(y_val, ens_pred))
        ens_prec = float(precision_score(y_val, ens_pred, zero_division=0))
        ens_rec = float(recall_score(y_val, ens_pred, zero_division=0))

        fold_metrics.append(
            {
                "fold": fold_idx,
                "train_end": pd.Timestamp(train_dates[-1]).strftime("%Y-%m-%d"),
                "val_start": pd.Timestamp(val_dates[0]).strftime("%Y-%m-%d"),
                "val_end": pd.Timestamp(val_dates[-1]).strftime("%Y-%m-%d"),
                "samples": int(len(y_val)),
                "baseline_auc": round(base_auc, 4),
                "accuracy": round(ens_acc, 4),
                "precision": round(ens_prec, 4),
                "recall": round(ens_rec, 4),
                "roc_auc": round(ens_auc, 4),
            }
        )
        print(
            f" Fold {fold_idx} | Val {fold_metrics[-1]['val_start']}..{fold_metrics[-1]['val_end']} "
            f"(n={len(y_val):>5}) | Base AUC={base_auc:.4f} -> Ens AUC={ens_auc:.4f} "
            f"({ens_auc - base_auc:+.4f}) | Acc={ens_acc:.4f} Prec={ens_prec:.4f}"
        )

    y_all = np.concatenate(y_all_list)
    base_probs = np.concatenate(base_prob_list)
    ens_probs = np.concatenate(ens_prob_list)

    def summarize(probs: np.ndarray) -> dict[str, Any]:
        preds = (probs >= 0.5).astype(int)
        hc_thresh, hc_stats = _find_high_confidence_threshold(y_all, probs)
        return {
            "accuracy": round(float(accuracy_score(y_all, preds)), 4),
            "precision": round(float(precision_score(y_all, preds, zero_division=0)), 4),
            "recall": round(float(recall_score(y_all, preds, zero_division=0)), 4),
            "f1": round(float(f1_score(y_all, preds, zero_division=0)), 4),
            "roc_auc": round(float(roc_auc_score(y_all, probs)), 4),
            "high_confidence_threshold": hc_thresh,
            "high_confidence_precision": hc_stats["precision"],
            "high_confidence_recall": hc_stats["recall"],
            "high_confidence_coverage_pct": hc_stats["coverage_pct"],
            "baseline_majority_acc": round(float(max(y_all.mean(), 1.0 - y_all.mean())), 4),
            "positive_rate": round(float(y_all.mean()), 4),
            "oof_samples": int(len(y_all)),
        }

    base_summary = summarize(base_probs)
    ens_summary = summarize(ens_probs)

    print("-" * 84)
    print(" BEFORE vs AFTER COMPARISON (identical chronological OOF validation dates)")
    print("-" * 84)
    print(f" {'Metric':<30} {'v1.0 XGB (20 feat)':>20} {'v2.0 Ensemble (29 feat)':>24} {'Delta':>9}")
    for key, label in [
        ("roc_auc", "ROC-AUC"),
        ("accuracy", "Accuracy @ 0.50"),
        ("precision", "Precision @ 0.50"),
        ("high_confidence_precision", "High-Confidence Precision"),
        ("recall", "Recall @ 0.50"),
        ("f1", "F1 Score @ 0.50"),
    ]:
        b_val = base_summary[key]
        e_val = ens_summary[key]
        print(f" {label:<30} {b_val:>20.4f} {e_val:>24.4f} {e_val - b_val:>+9.4f}")
    print(
        f"\n Optimal High-Confidence Threshold: >= {ens_summary['high_confidence_threshold']:.2f} "
        f"(Precision={ens_summary['high_confidence_precision']*100:.1f}%, "
        f"Coverage={ens_summary['high_confidence_coverage_pct']:.1f}% of bars)"
    )
    print(f" Ensemble Members: {', '.join(member_names)}")
    print("=" * 84 + "\n")

    return base_summary, ens_summary, fold_metrics, member_names


def log_model_run_to_supabase(metrics: dict[str, Any], samples_count: int) -> None:
    """Persist training run metrics into Supabase public.model_runs."""
    load_dotenv(ENV_PATH)
    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not supabase_url or not service_key:
        logger.warning(
            "Skipping Supabase model_runs logging: set SUPABASE_SERVICE_ROLE_KEY in backend/.env."
        )
        return

    try:
        from supabase import create_client

        client = create_client(supabase_url, service_key)
        payload = {
            "model_name": MODEL_NAME,
            "version": MODEL_VERSION,
            "accuracy": metrics["accuracy"],
            "precision_score": metrics.get("high_confidence_precision", metrics["precision"]),
            "recall_score": metrics["recall"],
            "roc_auc": metrics["roc_auc"],
            "samples_count": samples_count,
            "trained_at": datetime.now(timezone.utc).isoformat(),
        }
        client.table("model_runs").insert(payload).execute()
        logger.info("Logged model run v%s metrics to Supabase public.model_runs.", MODEL_VERSION)
    except Exception as exc:
        logger.warning("Failed to log model run to Supabase: %s", exc)


def train(
    years: int = 5,
    horizon: int = 5,
    target_pct: float = 0.03,
    n_splits: int = 5,
    log_run: bool = False,
) -> dict[str, Any]:
    """End-to-end v2.0 calibrated ensemble training pipeline."""
    tickers = get_tickers()
    period = f"{years}y"
    datasets = download_history(tickers, period=period)
    panel = build_training_panel(datasets, tickers=tickers, horizon=horizon, target_pct=target_pct)

    baseline_metrics, ensemble_metrics, fold_metrics, member_names = _evaluate_oof_pair(
        panel, n_splits=n_splits, embargo_days=horizon
    )

    logger.info(
        "Fitting final calibrated ensemble (%s) on %d clean samples...",
        ", ".join(member_names),
        len(panel),
    )
    final_ensemble, member_names = _fit_calibrated_ensemble(
        panel[EXTENDED_FEATURE_COLUMNS],
        panel["target"].to_numpy(),
        panel["date"],
        embargo_days=horizon,
        random_state=42,
    )

    importances_arr = final_ensemble.feature_importances_
    importances: dict[str, float] = {}
    if len(importances_arr) == len(EXTENDED_FEATURE_COLUMNS):
        importances = {
            feat: round(float(score), 5)
            for feat, score in sorted(
                zip(EXTENDED_FEATURE_COLUMNS, importances_arr),
                key=lambda pair: pair[1],
                reverse=True,
            )
        }
        print("Top 12 Feature Importances (Normalized Ensemble Weight):")
        for rank, (feat, score) in enumerate(list(importances.items())[:12], start=1):
            print(f"  {rank:>2}. {feat:<30} {score:.5f}")

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(final_ensemble, MODEL_PATH)

    metadata: dict[str, Any] = {
        "model_name": MODEL_NAME,
        "version": MODEL_VERSION,
        "ensemble_members": member_names,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "features": EXTENDED_FEATURE_COLUMNS,
        "feature_count": len(EXTENDED_FEATURE_COLUMNS),
        "target_definition": f"max(Close[t+1..t+{horizon}]) / Close[t] - 1 >= {target_pct:.4f}",
        "horizon_days": horizon,
        "target_pct": target_pct,
        "period": period,
        "universe_count": int(panel["ticker"].nunique()),
        "samples_count": int(len(panel)),
        "high_confidence_threshold": ensemble_metrics["high_confidence_threshold"],
        "metrics": ensemble_metrics,
        "baseline_v1_metrics": baseline_metrics,
        "cv_folds": fold_metrics,
        "feature_importances": importances,
    }
    FEATURES_PATH.write_text(json.dumps(metadata, indent=2), encoding="utf-8")

    logger.info("Saved calibrated ensemble to %s", MODEL_PATH)
    logger.info("Saved metadata to %s", FEATURES_PATH)

    if log_run:
        log_model_run_to_supabase(ensemble_metrics, len(panel))

    return metadata


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Train AlphaDesk v2.0 calibrated ensemble.")
    parser.add_argument("--years", type=int, default=5, help="Years of daily history (default: 5)")
    parser.add_argument("--horizon", type=int, default=5, help="Forward trading days (default: 5)")
    parser.add_argument(
        "--target-pct",
        type=float,
        default=0.03,
        help="Target gain threshold as decimal (default: 0.03 = +3%%)",
    )
    parser.add_argument("--splits", type=int, default=5, help="TimeSeriesSplit folds (default: 5)")
    parser.add_argument(
        "--log-run",
        action="store_true",
        help="Insert training metrics into Supabase model_runs table",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    train(
        years=args.years,
        horizon=args.horizon,
        target_pct=args.target_pct,
        n_splits=args.splits,
        log_run=args.log_run,
    )
