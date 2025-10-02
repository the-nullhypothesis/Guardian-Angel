# WhatsApp Health Monitoring System

## Overview

The WhatsApp Health Monitoring System is an advanced health assistant that integrates with WhatsApp to provide personalized health insights based on user vital signs data. Using AI technologies, the system monitors health patterns, detects anomalies, and communicates with users through a familiar messaging interface.

## Features

- **WhatsApp Integration**: Seamless communication through the WhatsApp platform
- **AI-Powered Health Analysis**: Processes and interprets vital signs data using advanced LLM models
- **Multi-Modal Communication**: Handles text messages, voice notes (with transcription), and interactive buttons
- **Data Visualization**: Generates visual representations of health metrics with highlighted anomalies
- **Scheduled Health Updates**: Configurable recurring health summaries (hourly/daily/one-time)
- **Urgency Detection**: Automatically classifies health situations requiring immediate attention
- **Personalized Health Context**: Maintains user history for contextual recommendations
- **Personal Information Collection**: Intelligently collects user information like age, height, and weight to provide more tailored health insights

## Technology Stack

- **Backend**: Node.js with Express
- **Database**: MongoDB
- **AI/ML**: OpenAI GPT models, LangChain framework
- **Vector Search**: Pinecone for semantic retrieval of relevant health information
- **Messaging**: WhatsApp Cloud API
- **Data Visualization**: Vega/Vega-Lite
- **Scheduling**: cron-job.org API integration

## Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/your-username/whatsapp-health-monitoring.git
   cd whatsapp-health-monitoring
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Create a .env file with the following variables:
   ```
   # WhatsApp API credentials
   ACCESS_TOKEN=your_whatsapp_cloud_api_token
   VERSION=v18.0
   PHONE_NUMBER_ID=your_whatsapp_phone_number_id
   VERIFY_TOKEN=your_webhook_verification_token
   BASE_URL=your_server_base_url
   
   # MongoDB configuration
   MONGODB_ATLAS_CLUSTER_URI=your_mongodb_connection_string
   MONGO_DB_NAME=your_database_name
   MONGO_HISTORY_COLLECTION=chat_history
   MONGO_LONG_HISTORY_COLLECTION=long_history
   
   # OpenAI configuration
   OPENAI_API_KEY=your_openai_api_key
   
   # Pinecone configuration
   PINECONE_API_KEY=your_pinecone_api_key
   PINECONE_INDEX_NAME=your_pinecone_index_name
   
   # Scheduling service
   CRON_JOB_API_KEY=your_cronjob_org_api_key
   ```

4. Start the server:
   ```bash
   node server.js
   ```

## Usage

### Webhook Configuration

Set up a webhook endpoint in your WhatsApp Business API account pointing to `/webhook` on your server.

### Available API Endpoints

- `POST /sendMessage`: Send a custom message to a WhatsApp user
- `POST /sendTemplate`: Send a template message to a WhatsApp user
- `POST /app-endpoint`: Process health data from a wearable device
- `POST /test-msg-endpoint`: Test the response generation system
- `POST /api/scheduled-jobs/:jobId`: Endpoint for scheduled job execution
- `GET /api/scheduled-jobs`: List all active scheduled jobs
- `DELETE /api/scheduled-jobs/:jobId`: Delete a scheduled job
- `POST /scheduleSummary`: Schedule a regular health summary for a user

### Client Interaction Flow

1. User sends a message via WhatsApp
2. System processes the message through webhook handlers
3. AI assistants analyze the request and relevant health data
4. System generates a personalized response
5. Response is sent back to the user through WhatsApp

## Architecture

The system follows a modular architecture:

- **server.js**: Main Express application and API endpoints
- **webhookHandler.js**: Processes incoming WhatsApp messages
- **messageHandler.js**: Handles different types of outgoing messages
- **prompt_generator.js**: Core AI conversation engine
- **assistants.js**: Specialized OpenAI assistants for different tasks
- **agent.js**: LangChain tools implementation for extended capabilities
- **db.js**: Database connectivity and collection management
- **personalInfoManager.js**: Manages the collection and storage of user personal information

## AI Capabilities

The system uses multiple specialized AI assistants:
- Data interpretation assistant
- Response quality reviewer
- Model selection assistant
- Prompt selection assistant

These work together to provide accurate, relevant, and user-friendly responses.

## Personal Information Management

The system includes a sophisticated approach to collecting and managing personal user information:

- **Automated Information Collection**: The system identifies when personal information (age, height, weight, gender, etc.) is missing and schedules periodic collection requests.
- **Smart Collection Logic**: When multiple fields are missing, the system intelligently selects a subset (maximum of 3) to ask about in a single interaction to avoid overwhelming the user.
- **Natural Language Requests**: Uses varied, conversational templates to request information in a natural, non-intrusive way.
- **Personalized Response Generation**: Once collected, personal information is used to provide more contextualized and relevant health insights.
- **Privacy-Focused**: Personal information is securely stored and only used to improve the quality of health recommendations.

## Data Visualization

The system can generate visual representations of health data using the Vega/Vega-Lite library, highlighting significant patterns and outliers for better user understanding.

## Scheduling System

Users can schedule health updates at different frequencies:
- Hourly updates
- Daily updates at specific times
- One-time updates on specific dates

## License

This project is licensed under the MIT License - see the LICENSE file for details.