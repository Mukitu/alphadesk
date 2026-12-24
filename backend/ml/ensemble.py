"""Serializable, leak-free calibrated soft-voting ensemble for AlphaDesk.

Lives in its own importable module so joblib.load() resolves the class cleanly
from FastAPI, sync scripts, and CLI runners alike.
"""

from __future__ import annotations

from typing import Any

import numpy as np
from sklearn.linear_model import LogisticRegression


class AlphaDeskCalibratedEnsemble:
    """Soft-voting ensemble combining XGBoost + HistGradientBoosting with Platt scaling.

    Calibration (LogisticRegression on logits) is fit on a strictly held-out
    chronological calibration slice inside the training window — never via
    non-temporal random K-Fold — ensuring zero forward leakage.
    """

    def __init__(
        self,
        estimators: list[tuple[str, Any]],
        weights: list[float] | None = None,
        calibrator: LogisticRegression | None = None,
    ) -> None:
        self.estimators = estimators
        if weights is None:
            self.weights = [1.0 / len(estimators)] * len(estimators)
        else:
            total = sum(weights)
            self.weights = [w / total for w in weights]
        self.calibrator = calibrator
        self.classes_ = np.array([0, 1])

    def _raw_blend_proba(self, X: Any) -> np.ndarray:
        """Compute weighted average positive-class probability across base learners."""
        probs = np.zeros(len(X), dtype=np.float64)
        for (_, estimator), weight in zip(self.estimators, self.weights):
            probs += weight * estimator.predict_proba(X)[:, 1]
        return np.clip(probs, 1e-6, 1.0 - 1e-6)

    def fit_calibrator(self, X_cal: Any, y_cal: np.ndarray) -> "AlphaDeskCalibratedEnsemble":
        """Fit a monotonic Platt (logistic) calibrator on strictly future training slice."""
        raw_probs = self._raw_blend_proba(X_cal)
        logits = np.log(raw_probs / (1.0 - raw_probs)).reshape(-1, 1)
        if len(np.unique(y_cal)) > 1:
            lr = LogisticRegression(C=1.0, solver="lbfgs", max_iter=500)
            lr.fit(logits, y_cal)
            self.calibrator = lr
        else:
            self.calibrator = None
        return self

    def predict_proba(self, X: Any) -> np.ndarray:
        """Return calibrated [P(y=0), P(y=1)] array matching sklearn interface."""
        raw_probs = self._raw_blend_proba(X)
        if self.calibrator is not None:
            logits = np.log(raw_probs / (1.0 - raw_probs)).reshape(-1, 1)
            pos = np.clip(self.calibrator.predict_proba(logits)[:, 1], 0.0, 1.0)
        else:
            pos = raw_probs
        neg = 1.0 - pos
        return np.column_stack([neg, pos])

    def predict(self, X: Any, threshold: float = 0.5) -> np.ndarray:
        return (self.predict_proba(X)[:, 1] >= threshold).astype(int)

    @property
    def feature_importances_(self) -> np.ndarray:
        """Return weighted feature importances when exposed by base estimators."""
        accum: np.ndarray | None = None
        used_weight = 0.0
        for (_, est), weight in zip(self.estimators, self.weights):
            imp = getattr(est, "feature_importances_", None)
            if imp is None:
                continue
            arr = np.asarray(imp, dtype=np.float64)
            if arr.sum() > 0:
                arr = arr / arr.sum()
            accum = arr * weight if accum is None else accum + arr * weight
            used_weight += weight
        if accum is None or used_weight == 0:
            return np.array([])
        return accum / used_weight
