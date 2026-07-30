#include <DFRobot_MAX30102.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_ADXL345_U.h>
#include <EEPROM.h>

#define USER_ID "000000000000"

// MAX30105 Sensor Initialization
DFRobot_MAX30102 sensor;

// ADXL345 Accelerometer Initialization
Adafruit_ADXL345_Unified accel = Adafruit_ADXL345_Unified(12345);

// Bluetooth Setup using HardwareSerial
#define RXD2 16  // GPIO16
#define TXD2 17  // GPIO17

// Define the pins based on ATmega328P pin mapping
#define BLUE_LED 10  // PB2 corresponds to digital pin 10 (blue)
#define RED_LED 9    // PB1 corresponds to digital pin 9 (red)
#define GREEN_LED 5  // PD5 corresponds to digital pin 5 (green)

// NTC Thermistor Configuration (skin temperature)
#define NTC_PIN A0            // Analog pin for NTC voltage divider
#define NTC_SERIES_R 10000.0  // Series resistor value (ohms)
#define NTC_NOMINAL_R 10000.0 // NTC resistance at 25°C (ohms)
#define NTC_NOMINAL_T 298.15  // 25°C in Kelvin
#define NTC_BETA 3950.0       // Beta coefficient of the NTC thermistor
#define ADC_MAX 1023.0        // 10-bit ADC resolution

// Variable to keep track of the current LED state
int currentLED = 0;  // 0 for blue, 1 for red, 2 for green

// Function to initialize LEDs and set them to LOW
void initializePins() {
  // Set LED pins as outputs
  pinMode(BLUE_LED, OUTPUT);
  pinMode(RED_LED, OUTPUT);
  pinMode(GREEN_LED, OUTPUT);

  // Set the bluetooth power pins as outputs
  pinMode(A1, OUTPUT);
  pinMode(A2, OUTPUT);
  pinMode(A3, OUTPUT);

  // Set all LEDs to LOW (off)
  digitalWrite(BLUE_LED, LOW);
  digitalWrite(RED_LED, LOW);
  digitalWrite(GREEN_LED, LOW);

  // BT State and EN pins to high impedance
  pinMode(4, INPUT);
  pinMode(3, INPUT);
  delay(1);
}

void LEDsOff(){
    // Set all LEDs to LOW (off)
  digitalWrite(BLUE_LED, LOW);
  digitalWrite(RED_LED, LOW);
  digitalWrite(GREEN_LED, LOW);
}

// Function to cycle through LEDs one by one
void cycleLEDs() {
  // Turn off the current LED
  if (currentLED == 0) {
    digitalWrite(BLUE_LED, LOW);
  } else if (currentLED == 1) {
    digitalWrite(RED_LED, LOW);
  } else if (currentLED == 2) {
    digitalWrite(GREEN_LED, LOW);
  }

  // Move to the next LED in sequence
  currentLED = (currentLED + 1) % 3;

  // Turn on the new current LED
  if (currentLED == 0) {
    digitalWrite(BLUE_LED, HIGH);
  } else if (currentLED == 1) {
    digitalWrite(RED_LED, HIGH);
  } else if (currentLED == 2) {
    digitalWrite(GREEN_LED, HIGH);
  }
}

void cycleLEDs(int i) {
  // Turn off the current LED
  if (currentLED == 0) {
    digitalWrite(BLUE_LED, LOW);
  } else if (currentLED == 1) {
    digitalWrite(RED_LED, LOW);
  } else if (currentLED == 2) {
    digitalWrite(GREEN_LED, LOW);
  }

  // Move to the next LED in sequence
  currentLED = (currentLED + 1) % 3;

  // Turn on the new current LED
  if (currentLED == 0) {
    analogWrite(BLUE_LED, i);
  } else if (currentLED == 1) {
    analogWrite(RED_LED, i);
  } else if (currentLED == 2) {
    analogWrite(GREEN_LED, i);
  }
}

// Read skin temperature from NTC thermistor via voltage divider on A0
// Returns temperature in degrees Celsius using the Beta-parameter Steinhart-Hart equation
float readNTCTemperature() {
  int adcValue = analogRead(NTC_PIN);
  if (adcValue == 0) return -999.0;  // Guard against division by zero

  // Convert ADC reading to NTC resistance (assuming NTC is on the low side of the divider)
  float resistance = NTC_SERIES_R * ((float)adcValue / (ADC_MAX - (float)adcValue));

  // Steinhart-Hart Beta equation: 1/T = 1/T0 + (1/B) * ln(R/R0)
  float steinhart = log(resistance / NTC_NOMINAL_R) / NTC_BETA;
  steinhart += 1.0 / NTC_NOMINAL_T;
  float temperatureC = (1.0 / steinhart) - 273.15;

  return temperatureC;
}

void sendATCommandWithVerification(const String& command) {
  Serial.println(command);  // Send the command
  delay(100);               // Small delay to allow the command to be processed

  // Continuously send "AT" until an "OK" response is received
  while (true) {
    Serial.println("AT");  // Send "AT" command to check connection
    delay(100);            // Delay to give time for a response

    // Wait for a response
    if (Serial.available()) {
      String response = Serial.readString();

      // Check if the response contains "OK"
      if (response.indexOf("OK") != -1) {
        break;  // Exit the loop if "OK" is received
      }
    }
  }
}

void BTOff() {
  Serial.end();
  pinMode(0, INPUT);
  pinMode(1, INPUT);
  digitalWrite(A1, LOW);
  digitalWrite(A2, LOW);
  digitalWrite(A3, LOW);
}

void BTOn() {
  digitalWrite(A1, HIGH);
  digitalWrite(A2, HIGH);
  digitalWrite(A3, HIGH);
  pinMode(0, OUTPUT);
  pinMode(1, OUTPUT);
  Serial.begin(9600);
  delay(10);
}

void configureBTModule() {
  if (EEPROM.read(0) != 1) {
    sendATCommandWithVerification("AT+NAMEBT05");
    cycleLEDs();

    sendATCommandWithVerification("AT+PIN123456");
    cycleLEDs();

    sendATCommandWithVerification("AT+POWE0");
    cycleLEDs();

    sendATCommandWithVerification("AT+ROLE0");
    cycleLEDs();

    delay(100);
    EEPROM.write(0, 1);  // Set the flag in EEPROM
  }
}

void setup() {
  Serial.begin(9600);

  initializePins();

  cycleLEDs();

  // Initialize MAX30105 Sensor
  if (sensor.begin()) {
    Serial.println("MAX30105 Sensor initialized");
    sensor.sensorConfiguration(0x05, SAMPLEAVG_4, MODE_MULTILED, SAMPLERATE_400, PULSEWIDTH_411, ADCRANGE_4096);
  } else {
    Serial.println("MAX30105 Sensor not found");
    while (1) {
      digitalWrite(GREEN_LED, HIGH);
      delay(100);
      digitalWrite(GREEN_LED, LOW);
      delay(100);
    }
  }
  cycleLEDs();

  // Initialize ADXL345 Accelerometer
  if (!accel.begin()) {
    Serial.println("ADXL345 not found");
    while (1) {
      digitalWrite(BLUE_LED, HIGH);
      delay(100);
      digitalWrite(BLUE_LED, LOW);
      delay(100);
    }

  } else {
    Serial.println("ADXL345 initialized");
    accel.setDataRate(ADXL345_DATARATE_50_HZ);  // Hardware rate ≥ software 34.4 Hz target
  }
  cycleLEDs();


  // for (int i = 0; i < 10; i++) {
  //   cycleLEDs();
  //   delay(100);
  // }

  BTOff();
  LEDsOff();
}

// --- Sampling-rate configuration ---
//   Accelerometer (ADXL345):  34.4 Hz  →  interval ≈ 29 070 µs
//   PPG (MAX30102):           31   Hz  →  interval ≈ 32 258 µs
//   Skin temperature (NTC):   1    Hz  →  interval = 1 000 ms

#define PPG_INTERVAL_US       32258UL   // 1 000 000 / 31
#define ACCEL_INTERVAL_US     29070UL   // 1 000 000 / 34.4
#define TEMP_INTERVAL_MS      1000UL    // 1 Hz
#define TRANSMIT_INTERVAL_MS  4000UL    // transmit every 4 s

#define PPG_BUFFER_SIZE   130
#define ACCEL_BUFFER_SIZE 150
#define TEMP_BUFFER_SIZE  10

struct PPGSample   { long irValue;       long redValue; };
struct AccelSample { float X;  float Y;  float Z; };
struct TempSample  { float ambientTemp;  float bodyTemp; };

PPGSample   ppgBuffer[PPG_BUFFER_SIZE];
size_t ppgHead = 0, ppgTail = 0;

AccelSample accelBuffer[ACCEL_BUFFER_SIZE];
size_t accelHead = 0, accelTail = 0;

TempSample  tempBuffer[TEMP_BUFFER_SIZE];
size_t tempHead = 0, tempTail = 0;

unsigned long lastPPGMicros      = 0;
unsigned long lastAccelMicros    = 0;
unsigned long lastTempMillis     = 0;
unsigned long lastTransmitMillis = 0;

void loop() {
  unsigned long nowUs = micros();
  unsigned long nowMs = millis();

  // --- Always drain MAX30102 FIFO to prevent overflow ---
  // Sensor runs at 100 Hz internally; we store only at 31 Hz below.
  long latestIR  = sensor.getIR();
  long latestRed = sensor.getRed();

  // --- Store PPG sample at 31 Hz ---
  if (nowUs - lastPPGMicros >= PPG_INTERVAL_US) {
    lastPPGMicros += PPG_INTERVAL_US;
    ppgBuffer[ppgHead].irValue  = latestIR;
    ppgBuffer[ppgHead].redValue = latestRed;
    ppgHead = (ppgHead + 1) % PPG_BUFFER_SIZE;
    if (ppgHead == ppgTail) ppgTail = (ppgTail + 1) % PPG_BUFFER_SIZE;
  }

  // --- Read & store accelerometer at 34.4 Hz ---
  if (nowUs - lastAccelMicros >= ACCEL_INTERVAL_US) {
    lastAccelMicros += ACCEL_INTERVAL_US;
    sensors_event_t event;
    accel.getEvent(&event);
    accelBuffer[accelHead].X = event.acceleration.x;
    accelBuffer[accelHead].Y = event.acceleration.y;
    accelBuffer[accelHead].Z = event.acceleration.z;
    accelHead = (accelHead + 1) % ACCEL_BUFFER_SIZE;
    if (accelHead == accelTail) accelTail = (accelTail + 1) % ACCEL_BUFFER_SIZE;
  }

  // --- Read & store skin temperature at 1 Hz ---
  if (nowMs - lastTempMillis >= TEMP_INTERVAL_MS) {
    lastTempMillis += TEMP_INTERVAL_MS;
    tempBuffer[tempHead].ambientTemp = sensor.readTemperatureC();
    tempBuffer[tempHead].bodyTemp    = readNTCTemperature();
    tempHead = (tempHead + 1) % TEMP_BUFFER_SIZE;
    if (tempHead == tempTail) tempTail = (tempTail + 1) % TEMP_BUFFER_SIZE;
  }

  // --- Periodic data transmission ---
  if (nowMs - lastTransmitMillis >= TRANSMIT_INTERVAL_MS) {
    cycleLEDs();
    BTOn();
    delay(3000);

    // Send all buffers using --S--/--E framed protocol
    Serial.print("--S--");

    // --- Accelerometer samples (A) ---
    size_t idx = accelTail;
    size_t tc  = 0;
    while (idx != accelHead) {
      Serial.print("A");  Serial.print(tc);  Serial.print(",");
      Serial.print(accelBuffer[idx].X);  Serial.print(",");
      Serial.print(accelBuffer[idx].Y);  Serial.print(",");
      Serial.print(accelBuffer[idx].Z);
      tc++;
      idx = (idx + 1) % ACCEL_BUFFER_SIZE;
    }

    // --- PPG samples (O) ---
    idx = ppgTail;
    tc  = 0;
    while (idx != ppgHead) {
      Serial.print("O");  Serial.print(tc);  Serial.print(",");
      Serial.print(ppgBuffer[idx].redValue);  Serial.print(",");
      Serial.print(ppgBuffer[idx].irValue);
      tc++;
      idx = (idx + 1) % PPG_BUFFER_SIZE;
    }

    // --- Temperature samples (T) ---
    idx = tempTail;
    tc  = 0;
    while (idx != tempHead) {
      Serial.print("T");  Serial.print(tc);  Serial.print(",");
      Serial.print(tempBuffer[idx].ambientTemp);  Serial.print(",");
      Serial.print(tempBuffer[idx].bodyTemp);
      tc++;
      idx = (idx + 1) % TEMP_BUFFER_SIZE;
    }

    Serial.print("--E");

    // Mark all transmitted data as consumed
    accelTail = accelHead;
    ppgTail   = ppgHead;
    tempTail  = tempHead;

    delay(100);   // ensure all data is transmitted
    BTOff();
    LEDsOff();

    // Reset timers to prevent catch-up burst after the ~3 s BT delay
    nowUs = micros();
    nowMs = millis();
    lastPPGMicros      = nowUs;
    lastAccelMicros    = nowUs;
    lastTempMillis     = nowMs;
    lastTransmitMillis = nowMs;
  }

  cycleLEDs(2);
}
