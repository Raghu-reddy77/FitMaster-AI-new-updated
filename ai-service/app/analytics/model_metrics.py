import json
import math
from pathlib import Path


TRAINING_HISTORY_PATH = Path(__file__).resolve().parents[2] / "saved_models" / "training_history.json"
CURVE_FIELDS = ("loss", "val_loss", "accuracy", "val_accuracy")


def is_finite_number(value):
    if isinstance(value, bool):
        return False
    try:
        return math.isfinite(float(value))
    except (TypeError, ValueError, OverflowError):
        return False


def load_training_history():
    if not TRAINING_HISTORY_PATH.is_file():
        raise FileNotFoundError("Training history is unavailable.")

    try:
        with TRAINING_HISTORY_PATH.open(encoding="utf-8") as history_file:
            history = json.load(history_file)
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError("Training history is invalid.") from error

    if not isinstance(history, dict):
        raise ValueError("Training history is invalid.")

    curves = [history.get(field) for field in CURVE_FIELDS]
    if any(not isinstance(curve, list) or not curve for curve in curves):
        raise ValueError("Training curves are incomplete.")
    if len({len(curve) for curve in curves}) != 1:
        raise ValueError("Training curves have inconsistent lengths.")
    if any(not is_finite_number(value) for curve in curves for value in curve):
        raise ValueError("Training curves contain invalid values.")

    for model_key in ("rf_metrics", "dnn_metrics"):
        metrics = history.get(model_key)
        if not isinstance(metrics, dict) or any(
            not is_finite_number(metrics.get(field))
            for field in ("test_accuracy", "f1_score")
        ):
            raise ValueError(f"{model_key} are incomplete.")

    return history
