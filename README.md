# **Guardian Angel: Democratizing Personal Health Monitoring in Low-Resource Settings**

Guardian Angel is an end-to-end health analytics platform designed for affordability, accessibility, and clarity in personal health monitoring—especially for Low and Middle-Income Countries (LMICs). It combines low-cost sensing technology with the reasoning power of Large Language Models (LLMs) to deliver actionable health insights through a simple and familiar interface.

---

## Directory Structure

| Directory       | Content                                                                                          |
|----------------|--------------------------------------------------------------------------------------------------|
| watch           | Firmware and hardware design for the screenless wearable band.                                   |
| app             | Android app source code and APK for communicating with the wearable and backend.                 |
| whatsapp-server | Backend system using Node.js, MongoDB, LangChain, and WhatsApp Business API.                     |
| vector-store    | Jupyter notebook for adding new documents to the vector store used in Retrieval-Augmented Generation (RAG). |
| eval    | Jupyter notebooks and csv files containing analysis and eval code + PDF file containing the deployment interview materials |

---

## Guardian Angel Workflow

The Guardian Angel system is divided into three core components:

1. **Wearable Band**
2. **Mobile Companion App**
3. **Backend Server with LLM Intelligence Layer**

![Guardian Angel Architecture](/assets/system%20architecture.jpg)

### 1. Wearable Band

* **Screenless Design:** Focuses on passive data collection to reduce user burden and maximize battery life.
* **Sensors:** Includes accelerometer (activity), PPG (heart rate & SpO2), and a temperature sensor.
* **BLE Connectivity:** Sends sensor data to the mobile app using Bluetooth Low Energy.
* **Key Files:**

  * `watchcode.ino`: Embedded firmware.
  * `hardware/`: Contains schematics, PCB layouts, and BOM.

### 2. Mobile Companion App

* **BLE Communication:** Uses FastBLE for secure and reliable device communication.
* **Data Processing:** Performs on-device filtering (Butterworth and high-pass) and rule-based anomaly detection.
* **Secure Transmission:** Sends filtered sensor data to the backend via HTTPS.
* **Simplified Signup:** Requires only phone number and password; demographic data collected via chatbot.
* **Key Files:**

  * `app-debug.apk`: Companion app APK.

### 3. Backend Server

* **LLM Pipeline:**

  * Extracts clinical features using lightweight models.
  * Uses LangChain for orchestration and adaptive model selection.
* **Sensor Analysis Pipeline:**

  * **Interpretation Module:** Converts raw data into HR, SpO2, temperature, and activity.
  * **Reasoning Module:** Merges extracted data with trends, demographics, and user profiles.
* **Conversational Interface:**

  * Hosted on WhatsApp using the Business API.
  * Supports multilingual, voice/text interaction.
  * Provides health summaries, alerts, and visualizations.
* **Tool Integration (LangChain):**

  * Task scheduling.
  * Data visualization via plotting API.
  * Real-time and historical data queries.
  * Optional RAG via Pinecone for personalized and informed responses.

---

## Setup Instructions

### Flashing the Firmware with Arduino IDE

1. Connect your microcontroller to your computer via USB.
2. Open `watchcode.ino` in the Arduino IDE.
3. Select the appropriate board and port from **Tools > Board / Port**.
4. Install any missing libraries as prompted.
5. Click the **Upload** button to flash the firmware onto the board.

### Running the Android App in Android Studio

1. Open Android Studio and select **Open an existing project**.
2. Navigate to the `app/` directory and open it.
3. Let Android Studio download required dependencies.
4. Connect an Android phone or start an emulator.
5. Click **Run** to install and launch the app on the device.

### Deploying the Node.js Backend Server

1. Navigate to the `whatsapp-server/` directory.
2. Install dependencies:

   ```bash
   npm install
   ```
3. Set up the `.env` file with API keys and configurations. A detailed list can be found in the `whatsapp-server` README.
4. Start the server:
   ```bash
   node index.js
   ```
5. Update the link in the app (`operation/BLEForegroundService.java`) to match the link to the server.
   If you are running locally, you may need to use a tool like ngrok to create an accessible link. Alternatively, you may use a Github CI/CD deployment with a provider such as DigitalOcean or Render.

---

## Usage

### General Usage

1. Pair band with phone via BLE.
2. Launch mobile app (runs in background).
3. Data automatically transmits to backend.
4. Interact via WhatsApp (voice/text) to:

   * Ask for recent health summaries.
   * Receive urgent alerts.
   * View visualizations.


