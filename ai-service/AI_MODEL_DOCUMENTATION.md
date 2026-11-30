# NexusTwin AI — AI/ML Model & Diagnostics Documentation

## 1. Anomaly Detection Model (`ai-service/main.py`)
- **Algorithm:** `scikit-learn` `IsolationForest` (`n_estimators=100`, `contamination=0.02`).
- **Features:** `[rpm_dev, current_dev, temp_c, vibration_rms, kurtosis, crest_factor]`.
- **Training Data Transparency:** Currently trained at startup on a synthetic 2,000-sample ISO 10816-3 normal operating envelope (`synthetic-iso10816-normal-envelope-5000`). Once plant-specific historical telemetry is collected in MongoDB, retrain on verified baseline runs before production use.

## 2. Anomaly Detection vs. Confirmed Fault Diagnosis
- The platform strictly distinguishes **statistical anomaly detection** (deviation from normal operating envelope) from **confirmed mechanical fault diagnosis**.
- Elevated Kurtosis (`> 3.5`) and RMS velocity (`> 1.8 mm/s`) trigger **suspected causes** and inspection recommendations rather than claiming confirmed bearing failure without physical verification.

## 3. Predictive Maintenance / RUL
- The What-If Simulation Lab uses a **preliminary thermal-fatigue surrogate** for trend visualization. Certified Remaining Useful Life (RUL) predictions require labelled run-to-failure datasets.
