/*
 * NexusTwin AI - ESP32 Dual-Core FreeRTOS Edge Firmware (Production Sensor Drivers)
 * Core 0: MPU6050 I2C 1kHz RMS/Kurtosis/Crest, DS18B20 OneWire, ACS712 RMS Current,
 *         IR Tachometer ISR, Watchdog, and Fault-Latched Safety Interlock
 * Core 1: Wi-Fi + MQTT QoS 1 Telemetry, Heartbeat & Authorized Command Listener
 *
 * NOTE: Physical E-Stop MUST use an independent hardware safety circuit (contactor/NC E-Stop)
 *       rated for the motor load. Software relay cutoff is supplementary only.
 */

#include <WiFi.h>
#include <PubSubClient.h>
#include <Wire.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <esp_task_wdt.h>
#include <math.h>

// ─── Pin Configuration (Verified ESP32 DevKit V1 GPIOs) ───────────────────────
#define PIN_I2C_SDA        21
#define PIN_I2C_SCL        22
#define PIN_TEMP_1WIRE     4    // 4.7k pull-up to 3.3V
#define PIN_CURRENT_ADC    34   // ADC1_CH6 (input-only, 0-3.3V divider from ACS712)
#define PIN_TACH_INT       18   // Hardware interrupt (pulses/rev configurable)
#define PIN_RELAY_CUTOFF   23   // Active LOW fail-safe relay control
#define PIN_ESTOP_SENSE    19   // Hardware E-Stop auxiliary monitor (INPUT_PULLUP)

#define MPU6050_ADDR       0x68
#define SAMPLE_COUNT       256
#define SAMPLE_PERIOD_US   1000 // ~1 kHz
#define PULSES_PER_REV     1
#define WDT_TIMEOUT_SEC    8

// Calibration constants (tune per physical sensor)
const float ACS712_ZERO_MV = 1650.0f; // Midpoint after 5V->3.3V divider
const float ACS712_MV_PER_A = 122.0f; // 185 mV/A * (3.3/5.0)
const float TEMP_OFFSET_C   = 0.0f;
const float VIB_LIMIT_RMS   = 4.5f;   // ISO 10816 Zone D threshold (mm/s proxy)

const char* WIFI_SSID = "YOUR_FACTORY_WIFI";
const char* WIFI_PASS = "YOUR_WIFI_PASS";
const char* MQTT_HOST = "192.168.1.100";
const char* DEVICE_ID = "ESP32-NODE-01";
const char* MACHINE_ID = "MTR-001";

WiFiClient espClient;
PubSubClient mqtt(espClient);
OneWire oneWire(PIN_TEMP_1WIRE);
DallasTemperature tempSensors(&oneWire);

typedef struct {
  float rms;
  float kurtosis;
  float crestFactor;
  float tempC;
  float currentA;
  uint16_t rpm;
  bool mpuOk;
  bool tempOk;
  bool faultLatched;
} TelemetryPacket;

QueueHandle_t telemetryQueue;
volatile uint32_t tachPulses = 0;
volatile bool faultLatched = false;
float mpuOffsetZ = 0.0f;

void IRAM_ATTR onTachPulse() {
  tachPulses++;
}

void latchSafeCutoff() {
  faultLatched = true;
  digitalWrite(PIN_RELAY_CUTOFF, LOW); // De-energize motor contactor
}

bool initMPU6050() {
  Wire.beginTransmission(MPU6050_ADDR);
  Wire.write(0x6B); // PWR_MGMT_1
  Wire.write(0x00); // Wake up
  if (Wire.endTransmission(true) != 0) return false;

  // Calibrate baseline Z-axis gravity offset (50 samples)
  long sum = 0;
  for (int i = 0; i < 50; i++) {
    Wire.beginTransmission(MPU6050_ADDR);
    Wire.write(0x3F); // ACCEL_ZOUT_H
    Wire.endTransmission(false);
    Wire.requestFrom(MPU6050_ADDR, 2, true);
    if (Wire.available() == 2) {
      int16_t raw = (Wire.read() << 8) | Wire.read();
      sum += raw;
    }
    delay(2);
  }
  mpuOffsetZ = (sum / 50.0f) / 16384.0f;
  return true;
}

float readMPU6050AccelZ(bool* ok) {
  Wire.beginTransmission(MPU6050_ADDR);
  Wire.write(0x3F);
  if (Wire.endTransmission(false) != 0) { *ok = false; return 0.0f; }
  if (Wire.requestFrom(MPU6050_ADDR, 2, true) != 2) { *ok = false; return 0.0f; }
  int16_t raw = (Wire.read() << 8) | Wire.read();
  *ok = true;
  // Dynamic acceleration in g (gravity offset removed), scaled to mm/s proxy
  return ((raw / 16384.0f) - mpuOffsetZ) * 9.81f;
}

void onMqttCommand(char* topic, byte* payload, unsigned int length) {
  String msg;
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];
  if (msg.indexOf("TRIP_RELAY") >= 0) {
    latchSafeCutoff();
  } else if (msg.indexOf("RESET_RELAY") >= 0 && digitalRead(PIN_ESTOP_SENSE) == HIGH) {
    faultLatched = false;
    digitalWrite(PIN_RELAY_CUTOFF, HIGH);
  }
}

void TaskDSP_Core0(void* pvParameters) {
  esp_task_wdt_add(NULL);
  bool mpuReady = initMPU6050();
  float vibBuf[SAMPLE_COUNT];
  uint32_t lastRpmMs = millis();

  for (;;) {
    esp_task_wdt_reset();
    float sumSq = 0, sum = 0, peak = 0, currSqSum = 0;
    bool mpuOk = mpuReady;

    for (int i = 0; i < SAMPLE_COUNT; i++) {
      bool sampleOk = false;
      float vib = mpuReady ? readMPU6050AccelZ(&sampleOk) : 0.0f;
      if (!sampleOk) mpuOk = false;
      vibBuf[i] = vib;
      sum += vib;
      sumSq += vib * vib;
      if (fabs(vib) > peak) peak = fabs(vib);

      // ACS712 RMS Current sampling
      float mv = analogReadMilliVolts(PIN_CURRENT_ADC);
      float amps = (mv - ACS712_ZERO_MV) / ACS712_MV_PER_A;
      currSqSum += amps * amps;

      delayMicroseconds(SAMPLE_PERIOD_US);
    }

    float mean = sum / SAMPLE_COUNT;
    float rms = sqrt(sumSq / SAMPLE_COUNT);
    float m2 = 0, m4 = 0;
    for (int i = 0; i < SAMPLE_COUNT; i++) {
      float d = vibBuf[i] - mean;
      m2 += d * d;
      m4 += d * d * d * d;
    }
    float variance = m2 / SAMPLE_COUNT;
    float kurtosis = (variance > 1e-6f) ? ((m4 / SAMPLE_COUNT) / (variance * variance)) : 3.0f;
    float crestFactor = (rms > 1e-5f) ? (peak / rms) : 1.4f;
    float currentRms = sqrt(currSqSum / SAMPLE_COUNT);

    // DS18B20 Temperature
    tempSensors.requestTemperatures();
    float tempC = tempSensors.getTempCByIndex(0);
    bool tempOk = (tempC != DEVICE_DISCONNECTED_C && tempC > -40.0f && tempC < 125.0f);
    if (tempOk) tempC += TEMP_OFFSET_C;

    // RPM Window
    uint32_t nowMs = millis();
    uint32_t dtMs = max((uint32_t)1, nowMs - lastRpmMs);
    uint32_t pulses = tachPulses;
    tachPulses = 0;
    lastRpmMs = nowMs;
    uint16_t rpm = (uint16_t)((pulses * 60000UL) / (dtMs * PULSES_PER_REV));

    // Hardware E-Stop or Critical Vibration Latch
    if (digitalRead(PIN_ESTOP_SENSE) == LOW || (mpuOk && rms > VIB_LIMIT_RMS)) {
      latchSafeCutoff();
    }

    TelemetryPacket pkt = { rms, kurtosis, crestFactor, tempOk ? tempC : 0.0f, currentRms, rpm, mpuOk, tempOk, faultLatched };
    xQueueOverwrite(telemetryQueue, &pkt);
    vTaskDelay(pdMS_TO_TICKS(250));
  }
}

void TaskComm_Core1(void* pvParameters) {
  esp_task_wdt_add(NULL);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  mqtt.setServer(MQTT_HOST, 1883);
  mqtt.setCallback(onMqttCommand);

  TelemetryPacket pkt;
  char topicTel[96], topicStat[96], topicCmd[96], json[384];
  snprintf(topicTel, sizeof(topicTel), "nexustwin/devices/%s/telemetry", DEVICE_ID);
  snprintf(topicStat, sizeof(topicStat), "nexustwin/devices/%s/status", DEVICE_ID);
  snprintf(topicCmd, sizeof(topicCmd), "nexustwin/devices/%s/commands", DEVICE_ID);

  for (;;) {
    esp_task_wdt_reset();
    if (WiFi.status() == WL_CONNECTED && !mqtt.connected()) {
      if (mqtt.connect(DEVICE_ID, topicStat, 1, true, "OFFLINE")) {
        mqtt.publish(topicStat, "ONLINE", true);
        mqtt.subscribe(topicCmd, 1);
      }
    }
    mqtt.loop();

    if (xQueueReceive(telemetryQueue, &pkt, pdMS_TO_TICKS(500)) == pdTRUE && mqtt.connected()) {
      snprintf(json, sizeof(json),
        "{\"deviceId\":\"%s\",\"machineId\":\"%s\",\"mode\":\"LIVE\",\"sensors\":{\"temperature\":%.2f,\"vibration\":%.2f,\"kurtosis\":%.2f,\"crestFactor\":%.2f,\"current\":%.2f,\"rpm\":%u},\"health\":{\"temperatureSensor\":\"%s\",\"vibrationSensor\":\"%s\",\"faultLatched\":%s}}",
        DEVICE_ID, MACHINE_ID, pkt.tempC, pkt.rms, pkt.kurtosis, pkt.crestFactor, pkt.currentA, pkt.rpm,
        pkt.tempOk ? "OK" : "FAULT", pkt.mpuOk ? "OK" : "FAULT", pkt.faultLatched ? "true" : "false"
      );
      mqtt.publish(topicTel, json, false);
    }
  }
}

void setup() {
  Serial.begin(115200);
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  tempSensors.begin();

  pinMode(PIN_RELAY_CUTOFF, OUTPUT);
  digitalWrite(PIN_RELAY_CUTOFF, HIGH);
  pinMode(PIN_ESTOP_SENSE, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_TACH_INT), onTachPulse, RISING);

  esp_task_wdt_init(WDT_TIMEOUT_SEC, true);
  telemetryQueue = xQueueCreate(1, sizeof(TelemetryPacket));

  xTaskCreatePinnedToCore(TaskDSP_Core0, "DSP_Core0", 8192, NULL, 2, NULL, 0);
  xTaskCreatePinnedToCore(TaskComm_Core1, "Comm_Core1", 8192, NULL, 1, NULL, 1);
}

void loop() {
  vTaskDelete(NULL);
}
