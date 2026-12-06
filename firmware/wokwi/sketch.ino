/*
  NexusTwin AI - Industrial Digital Twin IoT Simulator
  Board: ESP32 DevKit V1 (Wokwi)
  Inputs:
    MPU6050       -> vibration proxy (acceleration magnitude deviation)
    DS18B20       -> machine temperature
    Potentiometer -> simulated current (0-10 A)
    Potentiometer -> simulated DC bus voltage (0-24 V)
    KY-040        -> simulated shaft RPM (20 detents/revolution)
    Pushbutton    -> inject critical fault
    Pushbutton    -> reset injected fault
  Outputs:
    SSD1306 OLED, RGB LED, 3 status LEDs, buzzer, relay indicator
  NOTE: Relay is a simulation output only. Never connect this design directly
        to mains or industrial equipment.
*/

#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <OneWire.h>
#include <DallasTemperature.h>

#define I2C_SDA 21
#define I2C_SCL 22
#define TEMP_PIN 4
#define CURRENT_PIN 34
#define VOLTAGE_PIN 35
#define ENC_CLK 18
#define ENC_DT 19
#define FAULT_BUTTON 32
#define RESET_BUTTON 33
#define RGB_R 25
#define RGB_G 26
#define RGB_B 27
#define BUZZER_PIN 14
#define RELAY_PIN 13
#define GREEN_LED 16
#define YELLOW_LED 17
#define RED_LED 23

#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_ADDR 0x3C

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);
Adafruit_MPU6050 mpu;
OneWire oneWire(TEMP_PIN);
DallasTemperature tempSensor(&oneWire);

volatile long encoderTicks = 0;
volatile int lastCLK = HIGH;
volatile bool faultInjected = false;

unsigned long lastSample = 0;
unsigned long lastRpmCalc = 0;
unsigned long lastPrint = 0;
long previousTicks = 0;
float rpm = 0;
float temperatureC = 25.0;
float vibration = 0;
float currentA = 0;
float voltageV = 0;
float powerW = 0;
bool mpuReady = false;
bool oledReady = false;
bool tempReady = false;

enum MachineState { NORMAL_STATE, WARNING_STATE, CRITICAL_STATE };
MachineState machineState = NORMAL_STATE;

void IRAM_ATTR onEncoderChange() {
  int clk = digitalRead(ENC_CLK);
  int dt = digitalRead(ENC_DT);
  if (clk != lastCLK) {
    if (dt != clk) encoderTicks++;
    else encoderTicks--;
    lastCLK = clk;
  }
}

void setRgb(bool r, bool g, bool b) {
  // Wokwi RGB LED is configured as common cathode (active HIGH).
  digitalWrite(RGB_R, r);
  digitalWrite(RGB_G, g);
  digitalWrite(RGB_B, b);
}

void setOutputs() {
  digitalWrite(GREEN_LED, machineState == NORMAL_STATE);
  digitalWrite(YELLOW_LED, machineState == WARNING_STATE);
  digitalWrite(RED_LED, machineState == CRITICAL_STATE);

  if (machineState == NORMAL_STATE) {
    setRgb(false, true, false);
    digitalWrite(BUZZER_PIN, LOW);
    digitalWrite(RELAY_PIN, HIGH);  // simulated machine-enable relay
  } else if (machineState == WARNING_STATE) {
    setRgb(true, true, false);
    digitalWrite(BUZZER_PIN, LOW);
    digitalWrite(RELAY_PIN, HIGH);
  } else {
    setRgb(true, false, false);
    digitalWrite(BUZZER_PIN, HIGH);
    digitalWrite(RELAY_PIN, LOW);   // simulated trip / shutdown
  }
}

void readSensors() {
  if (mpuReady) {
    sensors_event_t a, g, t;
    mpu.getEvent(&a, &g, &t);
    float magnitude = sqrt(
      a.acceleration.x * a.acceleration.x +
      a.acceleration.y * a.acceleration.y +
      a.acceleration.z * a.acceleration.z
    );
    // Approximate dynamic acceleration after removing gravity.
    vibration = fabs(magnitude - 9.81f);
  }

  if (tempReady) {
    tempSensor.requestTemperatures();
    float t = tempSensor.getTempCByIndex(0);
    if (t > -50 && t < 150) temperatureC = t;
  }

  int rawCurrent = analogRead(CURRENT_PIN);
  int rawVoltage = analogRead(VOLTAGE_PIN);
  currentA = (rawCurrent / 4095.0f) * 10.0f;   // simulated 0-10 A
  voltageV = (rawVoltage / 4095.0f) * 24.0f;   // simulated 0-24 V
  powerW = currentA * voltageV;
}

void calculateRPM() {
  unsigned long now = millis();
  if (now - lastRpmCalc >= 2000) {
    noInterrupts();
    long ticks = encoderTicks;
    interrupts();
    long delta = labs(ticks - previousTicks);
    // KY-040 is configured as 20 detents/revolution; this is a demo estimate.
    rpm = (delta / 20.0f) * (60000.0f / (now - lastRpmCalc));
    previousTicks = ticks;
    lastRpmCalc = now;
  }
}

void evaluateMachine() {
  if (faultInjected || temperatureC >= 80.0f || vibration >= 5.0f ||
      currentA >= 9.5f) {
    machineState = CRITICAL_STATE;
  } else if (temperatureC >= 65.0f || vibration >= 2.5f ||
             currentA >= 8.0f) {
    machineState = WARNING_STATE;
  } else {
    machineState = NORMAL_STATE;
  }
  setOutputs();
}

const char* stateName() {
  if (machineState == CRITICAL_STATE) return "CRITICAL";
  if (machineState == WARNING_STATE) return "WARNING";
  return "NORMAL";
}

void updateDisplay() {
  if (!oledReady) return;
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println("NEXASTWIN AI | MACHINE 01");
  display.println("------------------------");
  display.print("State: "); display.println(stateName());
  display.print("Temp : "); display.print(temperatureC, 1); display.println(" C");
  display.print("Vib  : "); display.print(vibration, 2); display.println(" m/s2");
  display.print("Curr : "); display.print(currentA, 2); display.println(" A");
  display.print("RPM  : "); display.print(rpm, 0);
  display.print("  P:"); display.print(powerW, 0); display.println("W");
  display.display();
}

void publishSerialTelemetry() {
  // JSON line can be consumed by a serial bridge/backend during development.
  Serial.print("{\"deviceId\":\"NTX-MOTOR-01\",\"state\":\"");
  Serial.print(stateName());
  Serial.print("\",\"temperatureC\":"); Serial.print(temperatureC, 2);
  Serial.print(",\"vibrationMps2\":"); Serial.print(vibration, 3);
  Serial.print(",\"currentA\":"); Serial.print(currentA, 2);
  Serial.print(",\"voltageV\":"); Serial.print(voltageV, 2);
  Serial.print(",\"powerW\":"); Serial.print(powerW, 2);
  Serial.print(",\"rpm\":"); Serial.print(rpm, 1);
  Serial.print(",\"faultInjected\":"); Serial.print(faultInjected ? "true" : "false");
  Serial.println("}");
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  pinMode(ENC_CLK, INPUT_PULLUP);
  pinMode(ENC_DT, INPUT_PULLUP);
  pinMode(FAULT_BUTTON, INPUT_PULLUP);
  pinMode(RESET_BUTTON, INPUT_PULLUP);
  pinMode(RGB_R, OUTPUT); pinMode(RGB_G, OUTPUT); pinMode(RGB_B, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT); pinMode(RELAY_PIN, OUTPUT);
  pinMode(GREEN_LED, OUTPUT); pinMode(YELLOW_LED, OUTPUT); pinMode(RED_LED, OUTPUT);

  Wire.begin(I2C_SDA, I2C_SCL);
  oledReady = display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR);
  if (oledReady) {
    display.clearDisplay();
    display.setTextSize(1);
    display.setTextColor(SSD1306_WHITE);
    display.setCursor(0, 0);
    display.println("NexusTwin AI");
    display.println("Booting sensors...");
    display.display();
  }

  mpuReady = mpu.begin(0x68, &Wire);
  if (mpuReady) {
    mpu.setAccelerometerRange(MPU6050_RANGE_8_G);
    mpu.setGyroRange(MPU6050_RANGE_500_DEG);
    mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);
  }

  tempSensor.begin();
  tempReady = (tempSensor.getDeviceCount() > 0);

  lastCLK = digitalRead(ENC_CLK);
  attachInterrupt(digitalPinToInterrupt(ENC_CLK), onEncoderChange, CHANGE);
  lastRpmCalc = millis();

  Serial.println("NexusTwin AI simulator started.");
  Serial.println("Turn pots for current/voltage; rotate encoder for RPM.");
  Serial.println("Press red FAULT button to inject a critical fault.");
  Serial.println("Press green RESET button to clear injected fault.");
}

void loop() {
  if (digitalRead(FAULT_BUTTON) == LOW) {
    faultInjected = true;
  }
  if (digitalRead(RESET_BUTTON) == LOW) {
    faultInjected = false;
  }

  unsigned long now = millis();
  if (now - lastSample >= 1000) {
    lastSample = now;
    readSensors();
    calculateRPM();
    evaluateMachine();
    updateDisplay();
  }

  if (now - lastPrint >= 1000) {
    lastPrint = now;
    publishSerialTelemetry();
  }
  delay(5);
}
