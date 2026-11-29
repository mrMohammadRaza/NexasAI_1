# NEXUSTWIN AI – LATEST PROJECT UPDATE & APPLICATION ARCHITECTURE
**Event:** Central India Hackathon 4.0 (CIH 4.0) – The Deep-Tech Edition  
**Track:** Robotics & Automation / AI & Cognitive Systems  
**Organization:** Suryodaya College of Engineering & Technology (SCET), Nagpur & STBIF  
**Document Status:** Master Architectural Blueprint & Development Progress Record

---

## 1. Project Identity & Product Vision
- **Project Name:** NexusTwin AI
- **Full Name:** Intelligent Industrial Digital Twin & Autonomous Operations Platform
- **Target Audience:** Indian Micro, Small, and Medium Enterprises (MSMEs) & industrial shop-floors.
- **Vision:** An ultra-affordable, AI-powered industrial monitoring and Digital Twin platform connecting physical industrial rotating machines (motors, pumps, turbines) with their virtual 3D representations.
- **Integrated System Stack:**
  - Non-invasive IoT sensors + ESP32 edge microcontroller.
  - Edge DSP and TinyML anomaly detection.
  - Real-time 3D Digital Twin with component-level health visualization.
  - AI-powered fault diagnostics and predictive maintenance.
  - Autonomous hardware safety protection (<10ms emergency cutoff).

---

## 2. Finalized Application Architecture

### Frontend
- **Framework:** React.js + Vite (JavaScript / TypeScript)
- **Styling & UI:** Tailwind CSS + Framer Motion (Industrial dark-mode aesthetic)
- **3D Graphics & Shaders:** Three.js, React Three Fiber (R3F), `@react-three/drei`
- **Charts & Data Visuals:** Recharts

### Backend
- **Runtime:** Node.js + Express.js
- **Real-Time Communication:** Socket.IO (<50ms bi-directional telemetry broadcast)
- **APIs & Security:** RESTful API architecture + JWT Authentication

### IoT Communication & Messaging
- **Protocol:** MQTT (Eclipse Mosquitto / Cloud MQTT Broker) with QoS 1
- **Edge Microcontroller:** ESP32 DevKit V1 (Dual-Core 240 MHz)
- **Data Flow:** Edge Sensors $\to$ ESP32 $\to$ MQTT Broker $\to$ Node.js Backend $\to$ Socket.IO $\to$ React 3D Dashboard.

### Database
- **Primary Database:** MongoDB (Asset registry, user profiles, maintenance logs, incident archives, and aggregated time-series telemetry).

### Deployment Architecture
- **Local Network Deployment:** Docker Compose orchestration for factory-floor intranet operations.
- **Cloud Deployment:** Frontend on Vercel; Backend and MongoDB hosted on cloud infrastructure.
- **Hybrid Resilience:** Full offline local edge functionality even if cloud connection drops.

---

## 3. Application Modules (The 9 Core Views)

1. **Overview Dashboard:** Factory-wide operational KPIs, machine health scores, active devices, and high-priority alerts.
2. **3D Digital Twin:** Interactive virtual industrial motor, real-time RPM rotation synchronization, component-level strain/heat color visualization.
3. **Live Monitoring:** Real-time multi-channel telemetry streams (RPM, vibration velocity, Kurtosis, bearing temperature, motor current).
4. **Machine Fleet:** CRUD management of multiple industrial machines, motor specs, asset tagging, and physical-to-virtual pairing.
5. **AI Diagnostics:** TinyML anomaly detection results, fault classification (bearing spall, shaft misalignment, dynamic unbalance), severity ranking, and plain-English explanations.
6. **Alerts & Events:** Incident history, timestamped warning logs, ISO 10816 threshold breaches, and audio-visual notifications.
7. **Maintenance Management:** Predictive maintenance schedules, service logs, Remaining Useful Life (RUL) estimates, and work orders.
8. **Reports & Analytics:** Historical performance trends, uptime/downtime analytics, energy consumption, and downloadable PDF/CSV audit reports.
9. **Settings:** User management, role-based access control (Operator, Reliability Engineer, Admin), MQTT broker credentials, and sensor calibration.

---

## 4. Two Operating Modes (Strict Visual Distinction)

### Mode A: Simulation Mode
- Operates independently without requiring physical IoT hardware.
- Generates simulated realistic sensor telemetry with controllable noise profiles.
- Supports interactive fault injection scenarios (eccentric unbalance, thermal runaway, bearing micro-spalls).
- Essential for software demonstration, feature evaluation, and hackathon presentation.

### Mode B: Live Hardware Mode
- Actively connects to physical ESP32 edge units via MQTT/Socket.IO.
- Receives authentic physical measurements from MPU6050, DS18B20, ACS712, and LM393.
- Synchronizes the 3D Digital Twin with the real testbed in real time.
- Displays live TinyML inference and records verified physical safety incidents.

> **CRITICAL RULE:** The UI must display prominent status badges clearly distinguishing between **[SIMULATION MODE]** (Amber/Blue badge) and **[LIVE HARDWARE]** (Emerald Green badge) at all times.

---

## 5. Digital Twin 3D Specifications

- **Asset Representation:** Detailed 3D industrial motor assembly (Stator casing, rotor shaft, cooling fan, front & rear bearing housings, terminal box).
- **Kinematic Synchronization:** Real-time angular velocity and rotation matching the physical/simulated RPM.
- **Dynamic Thermal & Vibration Shader Heatmaps:**
  - 🟢 **Green (Normal / ISO Zone A-B):** Pristine operation ($V_{RMS} < 1.8\text{ mm/s}$, $T < 45^\circ\text{C}$).
  - 🟡 **Yellow (Advisory / Warning):** Incipient irregularity ($V_{RMS} = 1.8 - 2.8\text{ mm/s}$).
  - 🟠 **Orange (Anomaly / ISO Zone C):** High Kurtosis / micro-spall ($K > 3.5$, $V_{RMS} = 2.8 - 4.5\text{ mm/s}$).
  - 🔴 **Red (Critical Fault / ISO Zone D):** Imbalance / seizure danger ($V_{RMS} > 4.5\text{ mm/s}$, $T > 70^\circ\text{C}$).
- **Component-Level Highlighting:** The specific damaged part (e.g., Drive-End Bearing) pulses independently.
- **3D Asset Strategy:** Procedural baseline in Phase 1 $\to$ Upgraded with high-fidelity industrial `.glb` / `.gltf` asset in Phase 2.

---

## 6. Hardware Safety Integrity Constraint

- **Autonomous Hardware Safeguard:** The physical ESP32 executes on-chip safety interlocks independently of the web application, backend server, or cloud connectivity.
- If physical parameters breach critical safety thresholds (e.g., ISO Zone D or current surge), the ESP32 directly de-energizes the 5V optocoupled safety relay in **<10 milliseconds**.
- **Non-Negotiable Rule:** The web frontend and backend provide visualization, supervisory control, and analytical telemetry, but **must never compromise or delay the physical ESP32 emergency trip mechanism**.

---

## 7. Phased Development Roadmap

- **Phase 1 – Frontend Foundation (COMPLETED):**
  - React + Vite foundation established (`NexusTwin-AI/frontend`).
  - Procedural 3D motor, animated shaft/fan.
  - Simulated telemetry engine (RPM, Temp, Vibration, Current).
  - Performance charts, health indicators, fault simulation controls.
  - Operating mode selectors (Simulation vs. Live Hardware).
- **Phase 2 – Complete Frontend Application (UPCOMING OBJECTIVE):**
  - Implement all 9 application views with responsive navigation.
  - Integrate high-detail GLB industrial motor model into the Digital Twin.
  - Interactive fleet management, AI diagnostic explorer, and reports.
- **Phase 3 – Backend Services:**
  - Node.js Express server, MongoDB schema models, JWT auth, and Socket.IO real-time distributor.
- **Phase 4 – IoT & Telemetry Integration:**
  - MQTT broker bridge, ESP32 telemetry packet ingestion, and machine-to-device mapping.
- **Phase 5 – AI & Analytics Service:**
  - Edge TinyML anomaly score aggregation, diagnostic classification, and RUL estimations.
- **Phase 6 – Final Integration & Live CIH 4.0 Validation:**
  - End-to-end hardware-in-the-loop validation, Docker Compose deployment, and live presentation rehearsals.
