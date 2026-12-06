# NexusTwin AI – Wokwi ESP32 Simulation

This starter project models one industrial motor (`NTX-MOTOR-01`) with:
- MPU6050: vibration proxy using acceleration magnitude deviation
- DS18B20: machine temperature
- Potentiometer 1: simulated current (0–10 A)
- Potentiometer 2: simulated DC bus voltage (0–24 V)
- KY-040 rotary encoder: simulated shaft RPM
- SSD1306 OLED: local telemetry display
- RGB LED + green/yellow/red LEDs: machine health
- Buzzer: critical alarm
- Relay module: simulated trip output
- Red button: inject critical fault
- Green button: clear injected fault

## Import into Wokwi
1. Open https://wokwi.com/
2. Create a new ESP32 project.
3. Open `diagram.json` and replace its contents with this folder's file.
4. Open `sketch.ino` and replace its contents with this folder's file.
5. Open `libraries.txt` and add the listed libraries (or use Library Manager).
6. Start Simulation.

## Pin map
| Function | ESP32 GPIO |
|---|---:|
| MPU6050 SDA / OLED SDA | 21 |
| MPU6050 SCL / OLED SCL | 22 |
| DS18B20 DATA | 4 |
| Current potentiometer SIG | 34 |
| Voltage potentiometer SIG | 35 |
| Encoder CLK / DT | 18 / 19 |
| RGB R / G / B | 25 / 26 / 27 |
| Buzzer | 14 |
| Relay IN | 13 |
| Fault / Reset buttons | 32 / 33 |
| Green / Yellow / Red LEDs | 16 / 17 / 23 |

## How to test
1. Start with both potentiometers near the low end. State should be NORMAL (green).
2. Increase current above about 8 A: state becomes WARNING (yellow).
3. Increase current above about 9.5 A: state becomes CRITICAL (red, buzzer, relay off).
4. Change DS18B20 temperature in Wokwi's sensor controls:
   - 65°C: warning
   - 80°C: critical
5. Change MPU6050 acceleration controls to test vibration thresholds:
   - 2.5 m/s²: warning
   - 5.0 m/s²: critical
6. Rotate KY-040 to generate RPM pulses.
7. Press FAULT for a forced critical alarm. Press RESET to clear the injected fault (sensor thresholds still apply).

## Important engineering notes
- The potentiometers are simulated analog signals, not real current/voltage sensors.
- MPU6050 is for demonstrating the signal path and simple vibration logic. Industrial vibration diagnosis needs a suitable calibrated accelerometer and sampling/FFT strategy.
- RPM is an estimate based on encoder detents and is intended for demonstration.
- The relay is only a virtual output. Do not use this circuit to switch mains or industrial machinery.
- The firmware emits one JSON telemetry record per second to Serial Monitor. This is the integration seam for a serial bridge or a later MQTT/HTTP backend connection. This package does not claim to be connected to your hosted NexusTwin backend.

## Thresholds (demo values; tune against the machine and sensor)
- Temperature: warning >= 65°C; critical >= 80°C
- Vibration proxy: warning >= 2.5 m/s²; critical >= 5.0 m/s²
- Simulated current: warning >= 8.0 A; critical >= 9.5 A

## Next development stages
1. Validate every virtual input and output in Wokwi.
2. Add MQTT telemetry to your chosen broker/backend and define an authenticated device identity.
3. Replace analog potentiometers with isolated, properly rated current/voltage transducers.
4. Replace the hobby IMU with industrial vibration sensors for field trials.
5. Calibrate thresholds and validate anomaly detection against recorded machine data.
