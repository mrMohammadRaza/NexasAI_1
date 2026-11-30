# NexusTwin AI — ESP32 Firmware & Hardware Safety Setup

Firmware file: `firmware/nexustwin_esp32.ino`

## 1. Required Arduino / PlatformIO Libraries
- `PubSubClient` (Nick O'Leary)
- `OneWire` (Paul Stoffregen)
- `DallasTemperature` (Miles Burton)
- Built-in ESP32 libraries: `WiFi`, `Wire`, `esp_task_wdt`

## 2. Verified Wiring & Voltage Table
| Sensor / Module | Interface | ESP32 Pin | Power / Voltage Note |
| :--- | :--- | :--- | :--- |
| **MPU6050 (IMU)** | I2C (`SDA`/`SCL`) | `GPIO 21` / `GPIO 22` | `3.3V` VCC (3.3V I2C logic) |
| **DS18B20** | 1-Wire | `GPIO 4` | `3.3V` + `4.7kΩ` pull-up resistor between `GPIO 4` and `3.3V` |
| **ACS712-05B** | Analog (`ADC1_CH6`) | `GPIO 34` | Powered at `5V`; **must use a 2kΩ/3.3kΩ resistor divider** to keep ADC input ≤ `3.3V` |
| **IR Tachometer** | Digital Interrupt | `GPIO 18` | `3.3V` logic output |
| **5V Cutoff Relay** | Digital Output | `GPIO 23` | Active LOW control |
| **E-Stop Sense** | `INPUT_PULLUP` | `GPIO 19` | Auxiliary contact monitor only |

## 3. Hardware Safety Engineering Notice
- **Independent E-Stop:** Physical emergency stops must interrupt motor power via a hardwired safety contactor/relay rated for the motor voltage and current, completely independent of Wi-Fi, MQTT, or ESP32 software.
- **Fault Latching:** Once `latchSafeCutoff()` triggers, the motor will **never** auto-restart. An authorized `RESET_RELAY` command is only accepted if the physical E-Stop sense pin is `HIGH`.
- All hardware safety circuits must be validated by a qualified electrical/safety engineer before industrial deployment.
