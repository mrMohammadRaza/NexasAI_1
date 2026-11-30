"""
NexusTwin AI — FastAPI Diagnostic & Anomaly Detection Microservice
Implements:
  1. scikit-learn IsolationForest trained on synthetic normal-baseline operating envelopes
     (explicitly labeled as baseline-envelope trained until plant telemetry datasets are collected)
  2. Statistical DSP & ISO 10816-3 Severity Mapping
  3. Structured Root Cause Analysis (RCA) distinguishing anomaly detection from confirmed faults
  4. Physics-Informed What-If Thermal & Fatigue Surrogate
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import numpy as np
from datetime import datetime, timezone

try:
    from sklearn.ensemble import IsolationForest
    SKLEARN_AVAILABLE = True
except ImportError:
    SKLEARN_AVAILABLE = False

app = FastAPI(title="NexusTwin AI Diagnostics Microservice", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

MODEL_METADATA = {
    "model_version": "iforest-baseline-v2.0" if SKLEARN_AVAILABLE else "heuristic-fallback-v1.0",
    "training_dataset": "synthetic-iso10816-normal-envelope-5000",
    "trained_at": datetime.now(timezone.utc).isoformat(),
    "sklearn_enabled": SKLEARN_AVAILABLE,
    "feature_names": ["rpm_dev", "current_dev", "temp_c", "vibration_rms", "kurtosis", "crest_factor"]
}

iso_forest = None
if SKLEARN_AVAILABLE:
    rng = np.random.default_rng(42)
    # 2000 normal operating samples around ISO Zone A/B envelope
    normal_samples = np.column_stack([
        rng.normal(0.02, 0.015, 2000),   # rpm_dev
        rng.normal(0.05, 0.04, 2000),    # current_dev
        rng.normal(33.0, 4.0, 2000),     # temp_c
        rng.normal(0.55, 0.25, 2000),    # vibration_rms
        rng.normal(3.0, 0.22, 2000),     # kurtosis
        rng.normal(2.6, 0.3, 2000),      # crest_factor
    ])
    iso_forest = IsolationForest(contamination=0.02, random_state=42, n_estimators=100)
    iso_forest.fit(normal_samples)


class TelemetryInput(BaseModel):
    rpm: float = 1450.0
    rated_rpm: float = 1450.0
    current: float = 0.35
    rated_current: float = 0.35
    temperature: float = 31.5
    vibration_rms: float = 0.42
    kurtosis: float = 3.0
    crest_factor: float = 2.8


class WhatIfInput(BaseModel):
    load_percent: float = 0.0
    ambient_temp: float = 30.0
    bearing_wear: float = 0.0


@app.get("/health")
def health():
    return {
        "status": "OK",
        "service": "NexusTwin AI FastAPI Microservice",
        **MODEL_METADATA
    }


@app.get("/model/info")
def model_info():
    return MODEL_METADATA


@app.post("/diagnose")
def diagnose(data: TelemetryInput):
    rpm_dev = abs(data.rpm - data.rated_rpm) / max(data.rated_rpm, 1.0)
    curr_dev = max(0.0, (data.current - data.rated_current) / max(data.rated_current, 0.1))
    features = np.array([[rpm_dev, curr_dev, data.temperature, data.vibration_rms, data.kurtosis, data.crest_factor]])

    is_anomaly = False
    anomaly_score = 0.0
    if iso_forest is not None:
        pred = int(iso_forest.predict(features)[0])  # -1 = anomaly, 1 = normal
        raw_score = float(-iso_forest.decision_function(features)[0])
        is_anomaly = pred == -1
        anomaly_score = round(max(0.0, raw_score + 0.1), 4)
    else:
        anomaly_score = round(float(np.mean((features / np.array([[1, 1, 50, 2, 4, 4]])) ** 2)), 4)
        is_anomaly = anomaly_score > 0.25

    if data.vibration_rms < 0.71:
        zone, severity = "Zone A (Good)", "HEALTHY"
    elif data.vibration_rms < 1.8:
        zone, severity = "Zone B (Acceptable)", "HEALTHY"
    elif data.vibration_rms <= 4.5:
        zone, severity = "Zone C (Unsatisfactory)", "WARNING"
    else:
        zone, severity = "Zone D (Critical Danger)", "CRITICAL"

    suspected_causes = []
    if data.kurtosis > 3.5:
        suspected_causes.append("Impulsive bearing/impact stress (Kurtosis > 3.5 — requires physical inspection to confirm)")
    if data.vibration_rms > 1.8:
        suspected_causes.append("Elevated RMS vibration velocity (possible imbalance or shaft misalignment)")
    if data.temperature > 65.0:
        suspected_causes.append("Thermal elevation above 65°C baseline")
    if curr_dev > 0.3:
        suspected_causes.append("Phase current draw >30% above rated current")

    return {
        "model_version": MODEL_METADATA["model_version"],
        "is_anomaly": is_anomaly,
        "anomaly_score": anomaly_score,
        "iso_zone": zone,
        "severity": severity,
        "suspected_causes": suspected_causes or ["Nominal baseline operating envelope"],
        "evidence": {
            "vibration_rms": data.vibration_rms,
            "kurtosis": data.kurtosis,
            "temperature": data.temperature,
            "current_deviation_ratio": round(curr_dev, 3),
            "rpm_deviation_ratio": round(rpm_dev, 3),
        },
        "note": "Anomaly detection indicates statistical deviation from baseline; physical inspection is required to confirm mechanical fault."
    }


@app.post("/what-if")
def what_if(params: WhatIfInput):
    steady_temp = params.ambient_temp + 8.0 + (params.load_percent / 100.0) * 28.0 + (params.bearing_wear / 100.0) * 34.0
    pred_vib = 0.45 + (params.load_percent / 100.0) * 1.4 + (params.bearing_wear / 100.0) * 4.2
    minutes_to_critical = None
    if steady_temp > 70.0 or pred_vib > 4.5:
        excess = max(steady_temp - 65.0, (pred_vib - 3.5) * 12.0, 2.0)
        minutes_to_critical = max(3, round(180.0 / excess))
    return {
        "predicted_steady_temp": round(steady_temp, 1),
        "predicted_vibration_rms": round(pred_vib, 2),
        "minutes_to_critical": minutes_to_critical,
        "model_type": "preliminary-thermal-fatigue-surrogate"
    }
