#include <DFRobot_MAX30102.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_ADXL345_U.h>
#include <EEPROM.h>

#define USER_ID "923224018296"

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
  }
  cycleLEDs();


  // for (int i = 0; i < 10; i++) {
  //   cycleLEDs();
  //   delay(100);
  // }

  BTOff();
  LEDsOff();
}

int counter = 0;

struct dataSample {
  long irValue;
  long redValue;
  float temprature;
  float X;
  float Y;
  float Z;
};

struct dataSample circularBuffer[50];

size_t head = 0;
size_t tail = 0;

void loop() {
  // cycleLEDs(50);

  // Save the sensor data into the circular buffer
  circularBuffer[head].irValue = sensor.getIR();
  circularBuffer[head].redValue = sensor.getRed();
  circularBuffer[head].temprature = sensor.readTemperatureC();
  sensors_event_t event;
  accel.getEvent(&event);
  circularBuffer[head].X = event.acceleration.x;
  circularBuffer[head].Y = event.acceleration.y;
  circularBuffer[head].Z = event.acceleration.z;

  // Update the head and tail of the circular buffer
  head = (head + 1) % 50;
  if (head == tail) {
    tail = (tail + 1) % 50;  // Move tail forward if the buffer is full
  }

  // Increment the counter and handle data transmission at intervals
  counter++;
  if (counter == 10) {
    // for (int i = 0; i < 10; i++) {
    //   cycleLEDs();
    //   delay(100);
    // }
    cycleLEDs();
    BTOn();
    delay(3000);
    // Send all structs currently in the circular buffer via serial
    size_t index = tail;
    size_t transmission_counter = 0;
    while (index != head) {
      Serial.print(transmission_counter);
      Serial.print(",");
      Serial.print(circularBuffer[index].irValue);
      Serial.print(",");
      Serial.print(circularBuffer[index].redValue);
      Serial.print(",");
      Serial.print(circularBuffer[index].temprature);
      Serial.print(",");
      Serial.print(circularBuffer[index].X);
      Serial.print(",");
      Serial.print(circularBuffer[index].Y);
      Serial.print(",");
      Serial.print(circularBuffer[index].Z);
      // Serial.write(31); // delimiter
      Serial.print("!");

      transmission_counter++;
      index = (index + 1) % 50;
    }
    counter = 0;  // Reset the counter after handling the data
    delay(100);   // delay to ensure transmitted all data
    BTOff();
    LEDsOff();
  }
  cycleLEDs(2);
}