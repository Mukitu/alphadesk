"""AlphaDesk quantitative indicator engine, macro regime features, and briefings.

Computes 20 institutional technical indicator groups purely with vectorized
pandas/numpy (matching Wilder/pandas-ta definitions) with zero dependency on
numba so the engine runs reliably across Python 3.12+.

Feature sets:
  - FEATURE_COLUMNS (20): Core stationary single-stock indicator features (v1.0)
  - LAG_MOMENTUM_COLUMNS (5): Multi-day ROC lags & distance from 20-day high
  - REGIME_FEATURE_COLUMNS (4): SPY/QQQ macro trend & relative strength features
  - EXTENDED_FEATURE_COLUMNS (29): Full v2.0 feature matrix for ensemble training
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

# Exact 20 core scale-invariant single-stock features (v1.0 baseline)
FEATURE_COLUMNS: list[str] = [
    "rsi_14",
    "macd_norm",
    "macd_signal_norm",
    "macd_hist_norm",
    "bb_pct_b",
    "bb_width",
    "dist_ema_20",
    "dist_ema_50",
    "dist_ema_200",
    "dist_sma_50",
    "dist_sma_200",
    "atr_pct_14",
    "adx_14",
    "stoch_k",
    "stoch_d",
    "obv_zscore_20",
    "dist_pivot",
    "dist_support_s1",
    "dist_resistance_r1",
    "volume_ratio",
]

# Multi-day lag & momentum features (v2.0)
LAG_MOMENTUM_COLUMNS: list[str] = [
    "roc_1d",
    "roc_3d",
    "roc_5d",
    "roc_10d",
    "dist_high_20d",
]

# Macro market regime features derived from SPY & QQQ (v2.0)
REGIME_FEATURE_COLUMNS: list[str] = [
    "spy_above_sma200",
    "spy_rsi_14",
    "qqq_roc_5d",
    "relative_strength_vs_spy_20d",
]

# Complete v2.0 feature set (29 stationary features)
EXTENDED_FEATURE_COLUMNS: list[str] = [
    *FEATURE_COLUMNS,
    *LAG_MOMENTUM_COLUMNS,
    *REGIME_FEATURE_COLUMNS,
]

# Raw indicator fields persisted in Supabase indicators_json & API responses
INDICATOR_OUTPUT_COLUMNS: list[str] = [
    "rsi_14",
    "macd",
    "macd_signal",
    "macd_hist",
    "bb_upper",
    "bb_mid",
    "bb_lower",
    "ema_20",
    "ema_50",
    "ema_200",
    "sma_50",
    "sma_200",
    "atr_14",
    "adx_14",
    "stoch_k",
    "stoch_d",
    "obv",
    "pivot_point",
    "support_s1",
    "support_s2",
    "resistance_r1",
    "resistance_r2",
    "volume_ratio",
]


def _normalize_ohlcv_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Normalize yfinance DataFrame columns (including MultiIndex) to flat Title case."""
    out = df.copy()
    if isinstance(out.columns, pd.MultiIndex):
        out.columns = [str(col[0]).strip() for col in out.columns]
    rename_map: dict[str, str] = {}
    for col in out.columns:
        low = str(col).strip().lower()
        if low == "open":
            rename_map[col] = "Open"
        elif low == "high":
            rename_map[col] = "High"
        elif low == "low":
            rename_map[col] = "Low"
        elif low in ("close", "adj close") and "Close" not in rename_map.values():
            rename_map[col] = "Close"
        elif low == "volume":
            rename_map[col] = "Volume"
    out = out.rename(columns=rename_map)

    required = ["Open", "High", "Low", "Close", "Volume"]
    missing = [c for c in required if c not in out.columns]
    if missing:
        raise ValueError(f"OHLCV DataFrame missing required columns: {missing}")

    out = out[required].apply(pd.to_numeric, errors="coerce")
    out = out.dropna(subset=["Open", "High", "Low", "Close"])
    out["Volume"] = out["Volume"].fillna(0.0).clip(lower=0.0)
    out = out.sort_index()
    return out


def _safe_float(value: Any, decimals: int = 4, default: float = 0.0) -> float:
    """Convert any numeric value to a finite rounded Python float."""
    try:
        num = float(value)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(num):
        return default
    return round(num, decimals)


def _wilder_rma(series: pd.Series, period: int) -> pd.Series:
    """Wilder's smoothed moving average (alpha = 1 / period)."""
    return series.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()


def _compute_rsi(close: pd.Series, period: int = 14) -> pd.Series:
    """Wilder's RSI helper reused for equities and SPY regime series."""
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = (-delta).clip(lower=0.0)
    avg_gain = _wilder_rma(gain, period)
    avg_loss = _wilder_rma(loss, period)
    rs = avg_gain / avg_loss.replace(0.0, np.nan)
    rsi = 100.0 - (100.0 / (1.0 + rs))
    rsi = rsi.where(avg_loss != 0.0, 100.0)
    rsi = rsi.where(~((avg_gain == 0.0) & (avg_loss == 0.0)), 50.0)
    return rsi


def compute_indicators(raw_df: pd.DataFrame) -> pd.DataFrame:
    """Compute all 20 technical indicators, 20 core features, and 5 lag/momentum features."""
    df = _normalize_ohlcv_columns(raw_df)
    close = df["Close"]
    high = df["High"]
    low = df["Low"]
    volume = df["Volume"]

    # 1. RSI (14) — Wilder's smoothing
    df["rsi_14"] = _compute_rsi(close, 14)

    # 2-4. MACD (12, 26, 9)
    ema_12 = close.ewm(span=12, min_periods=12, adjust=False).mean()
    ema_26 = close.ewm(span=26, min_periods=26, adjust=False).mean()
    df["macd"] = ema_12 - ema_26
    df["macd_signal"] = df["macd"].ewm(span=9, min_periods=9, adjust=False).mean()
    df["macd_hist"] = df["macd"] - df["macd_signal"]

    # 5-7. Bollinger Bands (20, 2.0 std)
    bb_mid = close.rolling(window=20, min_periods=20).mean()
    bb_std = close.rolling(window=20, min_periods=20).std(ddof=0)
    df["bb_mid"] = bb_mid
    df["bb_upper"] = bb_mid + 2.0 * bb_std
    df["bb_lower"] = bb_mid - 2.0 * bb_std

    # 8-12. Moving Averages: EMA 20/50/200 and SMA 50/200
    df["ema_20"] = close.ewm(span=20, min_periods=20, adjust=False).mean()
    df["ema_50"] = close.ewm(span=50, min_periods=50, adjust=False).mean()
    df["ema_200"] = close.ewm(span=200, min_periods=200, adjust=False).mean()
    df["sma_50"] = close.rolling(window=50, min_periods=50).mean()
    df["sma_200"] = close.rolling(window=200, min_periods=200).mean()

    # 13. ATR (14) — Wilder's True Range
    prev_close = close.shift(1)
    tr = pd.concat(
        [
            high - low,
            (high - prev_close).abs(),
            (low - prev_close).abs(),
        ],
        axis=1,
    ).max(axis=1)
    df["atr_14"] = _wilder_rma(tr, 14)

    # 14. ADX (14) — Wilder's Directional Movement Index
    up_move = high.diff()
    down_move = -low.diff()
    plus_dm = pd.Series(
        np.where((up_move > down_move) & (up_move > 0.0), up_move, 0.0),
        index=df.index,
    )
    minus_dm = pd.Series(
        np.where((down_move > up_move) & (down_move > 0.0), down_move, 0.0),
        index=df.index,
    )
    atr_safe = df["atr_14"].replace(0.0, np.nan)
    plus_di = 100.0 * (_wilder_rma(plus_dm, 14) / atr_safe)
    minus_di = 100.0 * (_wilder_rma(minus_dm, 14) / atr_safe)
    di_sum = (plus_di + minus_di).replace(0.0, np.nan)
    dx = 100.0 * ((plus_di - minus_di).abs() / di_sum)
    df["plus_di_14"] = plus_di
    df["minus_di_14"] = minus_di
    df["adx_14"] = _wilder_rma(dx.fillna(0.0), 14)

    # 15-16. Stochastic Oscillator (%K 14, smoothed 3; %D 3)
    lowest_14 = low.rolling(window=14, min_periods=14).min()
    highest_14 = high.rolling(window=14, min_periods=14).max()
    stoch_range = (highest_14 - lowest_14).replace(0.0, np.nan)
    raw_k = 100.0 * ((close - lowest_14) / stoch_range)
    df["stoch_k"] = raw_k.rolling(window=3, min_periods=3).mean()
    df["stoch_d"] = df["stoch_k"].rolling(window=3, min_periods=3).mean()

    # 17. On-Balance Volume (OBV)
    direction = np.sign(close.diff()).fillna(0.0)
    df["obv"] = (direction * volume).cumsum()

    # 18-19. Classic Floor Pivot Point + Support (S1/S2) & Resistance (R1/R2)
    # Use previous completed session H/L/C to avoid intraday lookahead leakage.
    prev_high = high.shift(1)
    prev_low = low.shift(1)
    prev_c = close.shift(1)
    pivot = (prev_high + prev_low + prev_c) / 3.0
    prev_range = prev_high - prev_low
    df["pivot_point"] = pivot
    df["support_s1"] = (2.0 * pivot) - prev_high
    df["support_s2"] = pivot - prev_range
    df["resistance_r1"] = (2.0 * pivot) - prev_low
    df["resistance_r2"] = pivot + prev_range

    # 20. Volume Ratio (current volume / 20-day average volume)
    vol_sma_20 = volume.rolling(window=20, min_periods=20).mean().replace(0.0, np.nan)
    df["volume_ratio"] = volume / vol_sma_20

    # --- Core 20 stationary ML features ---
    close_safe = close.replace(0.0, np.nan)
    bb_span = (df["bb_upper"] - df["bb_lower"]).replace(0.0, np.nan)
    bb_mid_safe = df["bb_mid"].replace(0.0, np.nan)
    obv_mean_20 = df["obv"].rolling(window=20, min_periods=20).mean()
    obv_std_20 = df["obv"].rolling(window=20, min_periods=20).std(ddof=0).replace(0.0, np.nan)

    df["macd_norm"] = (df["macd"] / close_safe) * 100.0
    df["macd_signal_norm"] = (df["macd_signal"] / close_safe) * 100.0
    df["macd_hist_norm"] = (df["macd_hist"] / close_safe) * 100.0
    df["bb_pct_b"] = (close - df["bb_lower"]) / bb_span
    df["bb_width"] = (bb_span / bb_mid_safe) * 100.0
    df["dist_ema_20"] = ((close - df["ema_20"]) / df["ema_20"].replace(0.0, np.nan)) * 100.0
    df["dist_ema_50"] = ((close - df["ema_50"]) / df["ema_50"].replace(0.0, np.nan)) * 100.0
    df["dist_ema_200"] = ((close - df["ema_200"]) / df["ema_200"].replace(0.0, np.nan)) * 100.0
    df["dist_sma_50"] = ((close - df["sma_50"]) / df["sma_50"].replace(0.0, np.nan)) * 100.0
    df["dist_sma_200"] = ((close - df["sma_200"]) / df["sma_200"].replace(0.0, np.nan)) * 100.0
    df["atr_pct_14"] = (df["atr_14"] / close_safe) * 100.0
    df["obv_zscore_20"] = ((df["obv"] - obv_mean_20) / obv_std_20).clip(-5.0, 5.0)
    df["dist_pivot"] = ((close - df["pivot_point"]) / df["pivot_point"].replace(0.0, np.nan)) * 100.0
    df["dist_support_s1"] = ((close - df["support_s1"]) / close_safe) * 100.0
    df["dist_resistance_r1"] = ((df["resistance_r1"] - close) / close_safe) * 100.0

    # --- Multi-day lag & momentum features (v2.0) ---
    df["roc_1d"] = close.pct_change(1) * 100.0
    df["roc_3d"] = close.pct_change(3) * 100.0
    df["roc_5d"] = close.pct_change(5) * 100.0
    df["roc_10d"] = close.pct_change(10) * 100.0
    high_20d = high.rolling(window=20, min_periods=20).max().replace(0.0, np.nan)
    df["dist_high_20d"] = ((close - high_20d) / high_20d) * 100.0

    # Neutral defaults for market regime columns (overwritten by attach_market_regime_features)
    df["spy_above_sma200"] = 1.0
    df["spy_rsi_14"] = 50.0
    df["qqq_roc_5d"] = 0.0
    df["relative_strength_vs_spy_20d"] = 0.0

    df = df.replace([np.inf, -np.inf], np.nan)
    return df


def build_benchmark_regime_frame(
    spy_raw: pd.DataFrame | None,
    qqq_raw: pd.DataFrame | None = None,
) -> pd.DataFrame:
    """Compute SPY/QQQ macro regime series indexed by tz-naive trading date."""
    if spy_raw is None or spy_raw.empty:
        return pd.DataFrame()

    spy = _normalize_ohlcv_columns(spy_raw)
    spy_close = spy["Close"]
    spy_sma_200 = spy_close.rolling(window=200, min_periods=200).mean()

    regime = pd.DataFrame(index=pd.to_datetime(spy.index).tz_localize(None))
    regime["spy_above_sma200"] = (spy_close.to_numpy() > spy_sma_200.to_numpy()).astype(float)
    regime["spy_above_sma200"] = regime["spy_above_sma200"].where(spy_sma_200.notna().to_numpy(), np.nan)
    regime["spy_rsi_14"] = _compute_rsi(spy_close, 14).to_numpy()
    regime["spy_roc_20d"] = (spy_close.pct_change(20) * 100.0).to_numpy()
    regime.index.name = "date"

    if qqq_raw is not None and not qqq_raw.empty:
        qqq = _normalize_ohlcv_columns(qqq_raw)
        qqq_ret_5 = pd.Series(
            (qqq["Close"].pct_change(5) * 100.0).to_numpy(),
            index=pd.to_datetime(qqq.index).tz_localize(None),
            name="qqq_roc_5d",
        )
        regime = regime.join(qqq_ret_5, how="left")
    else:
        regime["qqq_roc_5d"] = 0.0

    regime = regime.sort_index()
    regime = regime[~regime.index.duplicated(keep="last")]
    return regime.replace([np.inf, -np.inf], np.nan)


def attach_market_regime_features(
    stock_df: pd.DataFrame,
    regime_frame: pd.DataFrame | None,
) -> pd.DataFrame:
    """Attach macro SPY/QQQ regime features using backward-only date alignment."""
    out = stock_df.copy()
    if regime_frame is None or regime_frame.empty:
        return out

    idx_naive = pd.to_datetime(out.index).tz_localize(None)
    aligned = regime_frame.reindex(idx_naive, method="ffill")

    stock_roc_20d = out["Close"].pct_change(20) * 100.0
    out["spy_above_sma200"] = aligned["spy_above_sma200"].to_numpy()
    out["spy_rsi_14"] = aligned["spy_rsi_14"].to_numpy()
    out["qqq_roc_5d"] = aligned["qqq_roc_5d"].to_numpy()
    spy_roc_20d = aligned["spy_roc_20d"].to_numpy()
    out["relative_strength_vs_spy_20d"] = stock_roc_20d.to_numpy() - spy_roc_20d

    return out.replace([np.inf, -np.inf], np.nan)


def extract_latest_indicators(df: pd.DataFrame) -> dict[str, float]:
    """Return a clean, JSON-safe dictionary of all latest raw technical indicators."""
    row = df.iloc[-1]
    result: dict[str, float] = {}
    for col in INDICATOR_OUTPUT_COLUMNS:
        decimals = 0 if col == "obv" else 4
        result[col] = _safe_float(row.get(col), decimals=decimals, default=0.0)
    result["plus_di_14"] = _safe_float(row.get("plus_di_14"), decimals=4, default=0.0)
    result["minus_di_14"] = _safe_float(row.get("minus_di_14"), decimals=4, default=0.0)
    return result


def compute_confluence_score(df: pd.DataFrame) -> tuple[int, dict[str, float]]:
    """Compute a deterministic institutional Confluence Score from 0 to 100."""
    latest = df.iloc[-1]
    prev = df.iloc[-2] if len(df) >= 2 else latest
    obv_5d_ago = df["obv"].iloc[-6] if len(df) >= 6 else df["obv"].iloc[0]

    close = _safe_float(latest["Close"])
    ema_20 = _safe_float(latest.get("ema_20"), default=close)
    ema_50 = _safe_float(latest.get("ema_50"), default=close)
    ema_200 = _safe_float(latest.get("ema_200"), default=close)
    sma_50 = _safe_float(latest.get("sma_50"), default=close)
    sma_200 = _safe_float(latest.get("sma_200"), default=close)
    rsi = _safe_float(latest.get("rsi_14"), default=50.0)
    macd = _safe_float(latest.get("macd"))
    macd_sig = _safe_float(latest.get("macd_signal"))
    macd_hist = _safe_float(latest.get("macd_hist"))
    prev_hist = _safe_float(prev.get("macd_hist"))
    stoch_k = _safe_float(latest.get("stoch_k"), default=50.0)
    stoch_d = _safe_float(latest.get("stoch_d"), default=50.0)
    bb_pct_b = _safe_float(latest.get("bb_pct_b"), default=0.5)
    pivot = _safe_float(latest.get("pivot_point"), default=close)
    s1 = _safe_float(latest.get("support_s1"), default=close)
    r1 = _safe_float(latest.get("resistance_r1"), default=close)
    adx = _safe_float(latest.get("adx_14"), default=20.0)
    plus_di = _safe_float(latest.get("plus_di_14"), default=20.0)
    minus_di = _safe_float(latest.get("minus_di_14"), default=20.0)
    vol_ratio = _safe_float(latest.get("volume_ratio"), default=1.0)
    obv = _safe_float(latest.get("obv"), default=0.0)

    trend = 0.0
    if close > ema_20:
        trend += 6.0
    if close > ema_50:
        trend += 6.0
    if close > ema_200:
        trend += 7.0
    if ema_20 > ema_50:
        trend += 4.0
    if sma_50 > sma_200:
        trend += 7.0

    momentum = 0.0
    if 45.0 <= rsi <= 68.0:
        momentum += 9.0
    elif 30.0 <= rsi < 45.0:
        momentum += 5.0
    elif rsi < 30.0:
        momentum += 7.0
    elif 68.0 < rsi <= 75.0:
        momentum += 5.0
    else:
        momentum += 2.0

    if macd > macd_sig:
        momentum += 6.0
    if macd_hist > prev_hist:
        momentum += 4.0

    if stoch_k > stoch_d and stoch_k < 85.0:
        momentum += 6.0
    elif stoch_k < 20.0:
        momentum += 4.0
    elif stoch_k > stoch_d:
        momentum += 2.0

    structure = 0.0
    if 0.35 <= bb_pct_b <= 0.85:
        structure += 10.0
    elif bb_pct_b < 0.20:
        structure += 7.0
    elif bb_pct_b > 0.95:
        structure += 3.0
    else:
        structure += 5.0

    if close >= pivot:
        structure += 6.0
    elif close >= s1:
        structure += 3.0
    if close > r1:
        structure += 4.0
    elif close > pivot:
        structure += 2.0

    strength = 0.0
    if adx >= 25.0:
        strength += 9.0 if plus_di >= minus_di else 2.0
    elif adx >= 18.0:
        strength += 6.0 if plus_di >= minus_di else 3.0
    else:
        strength += 4.0
    if plus_di > minus_di:
        strength += 6.0

    volume_score = 0.0
    if vol_ratio >= 1.5 and close >= _safe_float(prev["Close"], default=close):
        volume_score += 6.0
    elif vol_ratio >= 1.1:
        volume_score += 4.0
    elif vol_ratio >= 0.8:
        volume_score += 2.5
    else:
        volume_score += 1.0

    if obv > _safe_float(obv_5d_ago, default=obv):
        volume_score += 4.0

    breakdown = {
        "trend": round(min(trend, 30.0), 1),
        "momentum": round(min(momentum, 25.0), 1),
        "structure": round(min(structure, 20.0), 1),
        "strength": round(min(strength, 15.0), 1),
        "volume": round(min(volume_score, 10.0), 1),
    }
    total = int(round(max(0.0, min(100.0, sum(breakdown.values())))))
    return total, breakdown


def classify_signal(
    confluence_score: int,
    ml_bullish_prob: float | None = None,
    indicators: dict[str, float] | None = None,
    current_price: float | None = None,
) -> str:
    """Authoritative AlphaDesk signal classification shared by Screener, API, and Groq AI.

    Rules:
      - STRONG BUY: Confluence >= 82 AND (ML Breakout Prob >= 35% OR strong EMA 20/50/200
                    uptrend alignment with RSI 45-68)
      - BUY:        Confluence >= 68 (and not meeting Strong Buy)
      - HOLD:       Confluence 45-67 (displayed as Neutral / HOLD / WAIT)
      - SELL:       Confluence < 45
    """
    score = int(confluence_score)
    if score >= 82:
        ml_ok = (
            ml_bullish_prob is not None
            and math.isfinite(ml_bullish_prob)
            and ml_bullish_prob >= 0.35
        )
        trend_ok = False
        if indicators is not None and current_price is not None and current_price > 0:
            ema_20 = indicators.get("ema_20")
            ema_50 = indicators.get("ema_50")
            ema_200 = indicators.get("ema_200")
            rsi = indicators.get("rsi_14")
            if (
                ema_20 is not None
                and ema_50 is not None
                and ema_200 is not None
                and rsi is not None
            ):
                trend_ok = (
                    current_price > ema_20
                    and current_price > ema_50
                    and current_price > ema_200
                    and 45.0 <= rsi <= 68.0
                )
        if ml_ok or trend_ok:
            return "STRONG BUY"
        return "BUY"
    if score >= 68:
        return "BUY"
    if score >= 45:
        return "HOLD"
    return "SELL"


def build_executive_summary(
    ticker: str,
    company_name: str,
    current_price: float,
    change_percent: float,
    indicators: dict[str, float],
    confluence_score: int,
    signal_label: str,
    ml_bullish_prob: float | None = None,
) -> str:
    """Generate a concise, institutional-grade quantitative executive summary."""
    rsi = indicators.get("rsi_14", 50.0)
    macd = indicators.get("macd", 0.0)
    macd_sig = indicators.get("macd_signal", 0.0)
    macd_hist = indicators.get("macd_hist", 0.0)
    ema_20 = indicators.get("ema_20", current_price)
    ema_50 = indicators.get("ema_50", current_price)
    sma_200 = indicators.get("sma_200", current_price)
    adx = indicators.get("adx_14", 20.0)
    atr = indicators.get("atr_14", 0.0)
    bb_upper = indicators.get("bb_upper", current_price)
    bb_lower = indicators.get("bb_lower", current_price)
    pivot = indicators.get("pivot_point", current_price)
    s1 = indicators.get("support_s1", current_price)
    r1 = indicators.get("resistance_r1", current_price)
    vol_ratio = indicators.get("volume_ratio", 1.0)

    above_count = sum(
        [current_price > ema_20, current_price > ema_50, current_price > sma_200]
    )
    if above_count == 3:
        regime = "in a confirmed multi-timeframe uptrend above EMA20, EMA50, and SMA200"
    elif above_count == 2:
        regime = "in a constructive recovery structure holding above key medium-term averages"
    elif above_count == 1:
        regime = "in a mixed consolidation phase with overhead moving-average resistance"
    else:
        regime = "under sustained technical distribution below EMA20, EMA50, and SMA200"

    if rsi >= 70:
        rsi_note = f"overbought (RSI {rsi:.1f})"
    elif rsi <= 30:
        rsi_note = f"oversold (RSI {rsi:.1f})"
    elif rsi >= 55:
        rsi_note = f"bullish-tilted (RSI {rsi:.1f})"
    elif rsi <= 45:
        rsi_note = f"softening (RSI {rsi:.1f})"
    else:
        rsi_note = f"neutral (RSI {rsi:.1f})"

    macd_note = (
        f"MACD above signal (hist {macd_hist:+.2f})"
        if macd >= macd_sig
        else f"MACD below signal (hist {macd_hist:+.2f})"
    )

    adx_note = (
        f"strong directional conviction (ADX {adx:.1f})"
        if adx >= 25
        else f"moderate/developing trend strength (ADX {adx:.1f})"
    )

    if vol_ratio >= 1.4:
        vol_note = f"elevated institutional participation ({vol_ratio:.2f}x 20-day avg volume)"
    elif vol_ratio >= 0.9:
        vol_note = f"normal liquidity ({vol_ratio:.2f}x 20-day avg volume)"
    else:
        vol_note = f"muted volume conviction ({vol_ratio:.2f}x 20-day avg volume)"

    if ml_bullish_prob is not None and math.isfinite(ml_bullish_prob):
        ml_sentence = (
            f"The AlphaDesk calibrated ensemble assigns a {ml_bullish_prob * 100:.1f}% probability "
            f"of a >=3.0% upside move within the next 5 trading sessions."
        )
    else:
        ml_sentence = (
            "ML breakout probability is pending model training; "
            "rating reflects deterministic quantitative confluence."
        )

    move_sign = "+" if change_percent >= 0 else ""
    return (
        f"{company_name} ({ticker}) trades at ${current_price:,.2f} ({move_sign}{change_percent:.2f}%), "
        f"carrying a {signal_label} rating with a Confluence Score of {confluence_score}/100. "
        f"Price action is {regime}, showing {adx_note} and {vol_note}. "
        f"Momentum reads {rsi_note} with {macd_note}; Bollinger range spans "
        f"${bb_lower:,.2f}–${bb_upper:,.2f} (ATR ${atr:,.2f}). "
        f"Key institutional levels sit at Pivot ${pivot:,.2f}, Support S1 ${s1:,.2f}, "
        f"and Resistance R1 ${r1:,.2f}. {ml_sentence}"
    )
