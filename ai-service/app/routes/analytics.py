"""
FitMaster AI – Matplotlib Analytics and Evaluation Endpoints
"""

import re
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from ..models.schemas import AnalyticsGenerateRequest
from ..security import require_internal_api_key
from ..analytics.model_metrics import load_training_history
from ..analytics.chart_generator import (
    CHARTS_DIR,
    generate_daily_chart,
    generate_weekly_chart,
    generate_monthly_chart,
    generate_macro_chart,
    generate_weight_chart,
    generate_model_evaluation_charts
)

router = APIRouter(
    prefix="/analytics",
    tags=["Matplotlib Analytics"],
    dependencies=[Depends(require_internal_api_key)]
)

@router.get("/static/{filename}")
async def get_generated_chart(filename: str):
    user_chart = re.fullmatch(
        r"(?:daily_calories|weekly_trends|monthly_trends|weight_history|macro_distribution)_\d+\.png",
        filename
    )
    model_chart = re.fullmatch(r"model_(?:loss_curve|accuracy_curve)\.png", filename)
    if not user_chart and not model_chart:
        raise HTTPException(status_code=404, detail="Chart not found.")

    chart_path = (Path(CHARTS_DIR) / filename).resolve()
    if chart_path.parent != Path(CHARTS_DIR).resolve() or not chart_path.is_file():
        raise HTTPException(status_code=404, detail="Chart not yet generated.")
    return FileResponse(chart_path, media_type="image/png", headers={"Cache-Control": "private, max-age=60"})

@router.post("/generate")
async def generate_chart(payload: AnalyticsGenerateRequest):
    """
    Generate on-demand Matplotlib PNG charts for Node.js backend.
    """
    chart_type = payload.chart_type
    user_id = payload.user_id
    data = payload.data

    try:
        if chart_type == "daily_calories":
            filename = generate_daily_chart(user_id, data)
        elif chart_type == "weekly_trends":
            filename = generate_weekly_chart(user_id, data if isinstance(data, list) else [])
        elif chart_type == "monthly_trends":
            filename = generate_monthly_chart(user_id, data if isinstance(data, list) else [])
        elif chart_type == "weight_history":
            filename = generate_weight_chart(user_id, data if isinstance(data, list) else [])
        elif chart_type == "macro_distribution":
            filename = generate_macro_chart(user_id, data if isinstance(data, dict) else {})
        else:
            raise HTTPException(status_code=422, detail="Unsupported chart type.")

        return {
            "status": "success",
            "chart_type": chart_type,
            "chart_filename": filename,
            "chart_url": f"/api/analytics/static/{filename}"
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Chart generation failed: {str(e)}")

@router.get("/model-evaluation")
async def get_model_evaluation():
    """
    Generate and return convergence curves, loss graphs, and confusion matrix charts.
    """
    try:
        history = load_training_history()
        charts = generate_model_evaluation_charts(history)
        return {
            "status": "success",
            "model_name": "NutriFit Random Forest and Deep Neural Network",
            "metrics": {
                "random_forest": history["rf_metrics"],
                "deep_neural_network": history["dnn_metrics"]
            },
            "charts": charts
        }
    except (FileNotFoundError, ValueError) as e:
        raise HTTPException(status_code=503, detail="Model evaluation history is unavailable or invalid.") from e
    except Exception as e:
        raise HTTPException(status_code=500, detail="Model evaluation charts could not be generated.") from e
