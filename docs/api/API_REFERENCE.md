# NexusTwin AI — API & WebSocket Reference

Base URL (local): `http://localhost:5000/api`

## Health & System
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Returns service status, `dbMode` (`json-store` or `mongodb`), `mqttConnected`, `aiServiceUrl`, `machinesCount`, and `uptimeSeconds`. |

## Authentication
| Method | Endpoint | Body / Headers | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/login` | `{ email, password }` | Returns `{ token, user }` JWT (24h expiry). |
| `GET` | `/auth/me` | `Authorization: Bearer <token>` | Verifies JWT and returns `{ user }`. |

## Machine Fleet & Actuation
| Method | Endpoint | Body | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/machines` | — | List all machines with latest telemetry snapshot. |
| `POST` | `/machines` | `{ name, type, location, ratedRpm, ratedCurrent, deviceId }` | Register a new industrial asset. |
| `PATCH` | `/machines/:id` | Partial machine object | Update machine fields. |
| `DELETE` | `/machines/:id` | — | Remove machine from fleet. |
| `POST` | `/machines/:id/mode` | `{ mode: "SIMULATION" \| "LIVE" }` | Switch operating mode. |
| `POST` | `/machines/:id/fault` | `{ fault: "normal" \| "imbalance" \| "bearing_spall" \| "thermal_runaway" \| "misalignment" }` | Inject simulation fault & emit alert. |
| `POST` | `/machines/:id/safeguard` | — | Trigger `<10ms` relay cutoff / Safe Standby + MQTT command. |
| `POST` | `/machines/:id/reset` | — | Clear fault & reset machine to healthy baseline. |

## AI Diagnostics & Simulation
| Method | Endpoint | Body | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/ai/what-if` | `{ loadPercent, ambientTemp, bearingWear }` | Physics-informed steady-state temp, vibration, and 30-min curve. |
| `POST` | `/ai/copilot` | `{ machineId, question }` | Grounded ISO 10816-3 diagnosis citing live telemetry. |

## Alerts, Maintenance, Reports & Settings
- `GET /alerts` | `POST /alerts/:id/ack`
- `GET /maintenance` | `POST /maintenance` | `PATCH /maintenance/:id`
- `GET /reports/summary` | `GET /reports/export` (CSV download)
- `GET /settings` | `PUT /settings`

## Socket.IO Events
- `telemetry` (Server → Client): Real-time 1 Hz packet per machine (`rpm`, `vibrationRms`, `kurtosis`, `crestFactor`, `temperature`, `current`, `isoZone`, `anomalyScore`, `confidence`, `componentHeat`).
- `machine_updated` (Server → Client): Emitted on mode change, fault injection, or safeguard trip.
- `new_alert` (Server → Client): Emitted when an ISO 10816 breach or safeguard trip occurs.
