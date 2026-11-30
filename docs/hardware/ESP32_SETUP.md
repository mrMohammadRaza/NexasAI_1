# ESP32 Edge Hardware & Firmware Setup

Firmware source: `firmware/nexustwin_esp32.ino`

## Hardware Pinout Mapping
| Component | Interface | ESP32 GPIO |
| :--- | :--- | :--- |
| **MPU6050 (6-DOF IMU)** | I2C (`SDA`, `SCL`) | `GPIO 21` (SDA), `GPIO 22` (SCL), `3.3V` |
| **DS18B20 Temp Probe** | 1-Wire (4.7kΩ pull-up) | `GPIO 4` |
| **ACS712-05B Current** | Analog ADC1 | `GPIO 36` (`ADC1_CH0`) |
| **IR Optical Tachometer** | Digital Hardware Interrupt | `GPIO 18` |
| **5V Safe Cutoff Relay** | Digital Output (Active Low) | `GPIO 23` |
| **Emergency E-Stop** | Digital Input (`INPUT_PULLUP`) | `GPIO 19` |
| **L298N Motor PWM** | LEDC PWM | `GPIO 27` |

## Dual-Core FreeRTOS Architecture
- **Core 0 (`TaskDSP_Core0`)**: Runs 1 kHz timer-driven sampling, computes on-chip **RMS**, **Kurtosis**, and **Crest Factor**, and executes the `<10ms` cloud-independent hardware relay cutoff if `rms > 4.5 mm/s` or `E-Stop` is pressed.
- **Core 1 (`TaskComm_Core1`)**: Connects to Wi-Fi and publishes JSON telemetry over MQTT QoS 1 to topic `nexustwin/<DEVICE_ID>/telemetry`.

## Flashing Steps
1. Open `firmware/nexustwin_esp32.ino` in Arduino IDE (with ESP32 board package) or PlatformIO.
2. Install `PubSubClient` library.
3. Update `WIFI_SSID`, `WIFI_PASS`, and `MQTT_HOST` (do not commit credentials).
4. Flash to ESP32 DevKit V1 at `115200` baud, then switch the machine mode in the web UI to `[LIVE HARDWARE]`.
