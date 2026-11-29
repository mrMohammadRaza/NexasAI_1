# NexusTwin AI - Master Project Context & Scaffolding
**Event:** Central India Hackathon 4.0 (CIH 4.0) – The Deep-Tech Edition  
**Host Institution:** Suryodaya College of Engineering & Technology (SCET), Nagpur & STBIF  
**Domain Track:** Robotics & Automation / AI & Cognitive Systems  
**Project Full Name:** NexusTwin AI: Intelligent Industrial Digital Twin & Autonomous Operations Platform  
**Selected Best Project:** Rank #1 (Selected from 23 Deep-Tech Real-Life Candidates)  
**Latest Architecture Specification:** [LATEST_PROJECT_UPDATE_CIH4.md](file:///c:/Users/lenovo/OneDrive/Desktop/CIH%20project/NexusTwin-AI/docs/architecture/LATEST_PROJECT_UPDATE_CIH4.md)

---

## 1. Executive Summary & Value Proposition
NexusTwin AI is an affordable, AI-powered industrial monitoring and Digital Twin platform designed primarily for Indian MSMEs.
It connects a physical 12V DC industrial rotating machine testbed with an interactive 3D WebGL Digital Twin in React Three Fiber.
- **Physical Edge:** ESP32 running FreeRTOS dual-core tasks for 1 kHz vibration (MPU6050), temperature (DS18B20), current (ACS712), and tachometer (LM393) sampling.
- **Edge Intelligence:** On-chip Kurtosis, Crest Factor, RMS velocity (ISO 10816), and TinyML Autoencoder anomaly detection.
- **Telemetry Layer:** MQTT Broker -> Node.js Express Backend -> MongoDB -> Socket.IO (<50ms real-time broadcast).
- **Frontend Stack:** React.js + Vite, Tailwind CSS, Framer Motion, Three.js / React Three Fiber, Recharts.
- **Dual Operating Modes:** 
  - *Simulation Mode:* Generates realistic sensor physics and fault scenarios for standalone demos.
  - *Live Hardware Mode:* Synchronizes directly with physical ESP32 telemetry via MQTT/Socket.IO.
- **Visual Twin:** Interactive 3D motor mesh with dynamic GLSL/CSS component-level health shaders (Green, Yellow, Orange, Red).
- **Autonomous Safeguard:** Closed-loop hardware cutoff relay tripping within 10ms of critical fault detection (100% independent of cloud/frontend).

---

## 2. Directory Structure
```
c:\Users\lenovo\OneDrive\Desktop\CIH project\
│
├── CIH_4.0_Top5_DeepTech_Project_Guide.pdf   (Master 15-Page Dossier)
├── NexusTwin_AI_CIH4_Presentation.pptx     (Official CIH 4.0 Slide Deck)
├── NexusTwin_Hardware_Simulation.mp4       (1080p Hardware Simulation Video)
├── NexusTwin_Hardware_BOM_Prices.png       (1600x1200 BOM Infographic Poster)
│
└── NexusTwin-AI/
    ├── firmware/            (ESP32 FreeRTOS C++ source code & platformio.ini)
    ├── backend/             (Node.js Express, MongoDB, MQTT client, Socket.IO server)
    ├── frontend/            (React + Vite, Tailwind CSS, Three.js, React Three Fiber, Recharts)
    │   ├── public/
    │   └── src/             (Phase 1 starter foundation completed; Phase 2 ready)
    ├── ai-service/          (Python FastAPI, PyTorch/TinyML Autoencoder, NumPy FFT DSP)
    ├── docs/
    │   ├── hardware/        (Circuit pinout diagrams, BOM, wiring schematics)
    │   └── architecture/    (System architecture, database schema, LATEST_PROJECT_UPDATE_CIH4.md)
    ├── PROJECT_MASTER_CONTEXT.md
    └── README.md
```

---

## 3. The 9 Core Application Modules
1. **Overview Dashboard:** Factory-wide operational KPIs, machine health scores, active devices, and high-priority alerts.
2. **3D Digital Twin:** Interactive virtual industrial motor, real-time RPM rotation synchronization, component-level strain/heat color visualization.
3. **Live Monitoring:** Real-time multi-channel telemetry streams (RPM, vibration velocity, Kurtosis, bearing temperature, motor current).
4. **Machine Fleet:** CRUD management of multiple industrial machines, motor specs, asset tagging, and physical-to-virtual pairing.
5. **AI Diagnostics:** TinyML anomaly detection results, fault classification (bearing spall, shaft misalignment, dynamic unbalance), severity ranking, and plain-English explanations.
6. **Alerts & Events:** Incident history, timestamped warning logs, ISO 10816 threshold breaches, and audio-visual notifications.
7. **Maintenance Management:** Predictive maintenance schedules, service logs, Remaining Useful Life (RUL) estimates, and work orders.
8. **Reports & Analytics:** Historical performance trends, uptime/downtime analytics, energy consumption, and downloadable PDF/CSV audit reports.
9. **Settings:** User management, role-based access control, MQTT broker credentials, and sensor calibration.

---

## 4. Phased Development Roadmap
- **Phase 1 – Frontend Foundation (COMPLETED):**
  - React + Vite starter project initialized in `frontend/`.
  - Industrial dashboard layout, procedural 3D motor, animated shaft/fan.
  - Simulated telemetry engine, performance charts, health status badges.
  - Fault injection controls and Simulation/Live Hardware mode toggles.
- **Phase 2 – Complete Frontend Application (UPCOMING OBJECTIVE):**
  - Develop all 9 remaining modules, routing, and sub-pages.
  - Upgrade procedural 3D motor with high-detail industrial `.glb` / `.gltf` model.
  - Responsive layouts (desktop and tablet).
- **Phase 3 – Backend Services:** Node.js Express server, MongoDB schema models, JWT auth, and Socket.IO real-time distributor.
- **Phase 4 – IoT Integration:** MQTT broker bridge, ESP32 telemetry packet ingestion, and machine-to-device mapping.
- **Phase 5 – AI Integration:** Edge TinyML anomaly score aggregation, diagnostic classification, and RUL estimations.
- **Phase 6 – Final Integration & Validation:** End-to-end hardware-in-the-loop validation, Docker Compose deployment, and live hackathon pitch preparation.
