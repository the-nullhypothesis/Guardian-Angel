const { ChatOpenAI, OpenAIEmbeddings } = require("@langchain/openai");
const { ConversationChain } = require("langchain/chains");
const { PromptTemplate } = require("@langchain/core/prompts");
const {
  BufferMemory,
  BufferWindowMemory,
  ConversationSummaryMemory,
  ConversationSummaryBufferMemory,
} = require("langchain/memory");
const {
  MongoDBAtlasVectorSearch,
  MongoDBChatMessageHistory,
} = require("@langchain/mongodb");
const { StringOutputParser } = require("@langchain/core/output_parsers");
const { formatDocumentsAsString } = require("langchain/util/document");
const { PineconeStore } = require("@langchain/pinecone");
const { Pinecone: PineconeClient } = require("@pinecone-database/pinecone");
const {
  RunnableSequence,
  RunnablePassthrough,
} = require("@langchain/core/runnables");
const {
  getLongHistoryCollection,
  getHistoryCollection,
  getDataCollection,
  getAlertCollection,
  getPersonalDataCollection,
  getResponseTrackingCollection
} = require("./db.js");
const { parse } = require("path");
const { interpretData, reviewResponse } = require("./assistants.js");
const { DateTime } = require("luxon");
require("dotenv").config();

const historycollection = getHistoryCollection();
const longhistorycollection = getLongHistoryCollection();
const datacollection = getDataCollection();
const alertcollection = getAlertCollection();
const personalcollection = getPersonalDataCollection();

// Initialize the prompt template for raw health data (as a string)
const healthDataPrompt = new PromptTemplate({
  inputVariables: ["history", "health_data", "alerts", "personal"],
  template: `
    User's Health History:
    <History>:\n{history}\n</History>

    About the User:
    <About>{personal}</About>

    Health Data:
    <Health Data>:\n{health_data}\n</Health Data>

    Alerts:
    <Alerts>{alerts}</Alerts>

    Task:
    - Analyze the provided health data by comparing it to the user's history, contextualizing it in their information, offering insights or recommendations.
    - Focus on detailed activity data (e.g., accelerometer or movement patterns).
    - Return your analysis as one paragraph without newlines or carriage returns.
    - If all vitals are normal and consistent with the history, state that the vitals are okay.
    - Highlight any abnormal physiological data not already mentioned in the user's history.
    - If data suggests an issue (such as a fall, unusually low activity, or abnormal measurements), provide clear and actionable insights (avoid prescribing medication).
    - Keep the response under 100 tokens.
    - When determining urgency, evaluate these conditions with the following thresholds:
      1. Heart Rate: Trigger if above 100 bpm or below 50 bpm.
      2. Blood Oxygen Concentration: Trigger if below 95%.
      3. Body Temperature: Trigger if above 100.4°F (38°C) or below 95°F (35°C).
      4. Activity Data: Trigger if a fall is detected or if there is a significant drop (e.g., more than 50%) in usual movement/activity patterns.
    - Set URGENCY to "urgent" if any of these conditions are met; otherwise, set it to "not urgent" (err on the side of "not urgent" unless a condition is triggered).
    - Return a JSON response with:
      • "URGENCY": Let's think step by step: Identify alert conditions in the vital signs and activity data as listed and mark as "urgent" if any condition is abnormal; else "not urgent".
      • "RESPONSE": A concise summary of findings and recommendations, starting with a restatement of the alert that was triggered, if applicable.
    `,
});

function createHealthDataPrompt(history, healthData, alertsText, personalInfo) {
  return healthDataPrompt.format({
    history: history,
    health_data: healthData,
    alerts: alertsText,
    personal: personalInfo,
  });
}

/**
 * Track urgent responses in the response tracking collection
 */
async function trackUrgentResponse(sessionId, response) {
    try {
        const responseTrackingCollection = await getResponseTrackingCollection();
        const formattedPhoneNumber = sessionId.startsWith("+") ? sessionId : `+${sessionId}`;
        const timestamp = DateTime.now().setZone("Asia/Karachi").toFormat("yyyy-MM-dd HH:mm:ss");
        
        // Prepare tracking data
        const responseData = {
            PERSONAL: "none",
            IMAGE: "none",
            URGENCY: "urgent",
            RESPONSES: [response],
            QUESTIONS: "none",
        };
        
        const trackingData = {
            sessionId: formattedPhoneNumber,
            timestamp,
            userQuery: "app_data_analysis",
            responseData,
            metadata: {
                isFromReminder: false,
                isFollowUp: false,
                isNudge: false,
                model: "gpt-4o-mini",
                promptType: "urgent_app_response",
                status: "success",
                executionTime: 0
            }
        };
        
        // Check if a document for this session already exists
        const existingDoc = await responseTrackingCollection.findOne({ sessionId: formattedPhoneNumber });
        
        if (existingDoc) {
            // Update the existing document
            await responseTrackingCollection.updateOne(
                { sessionId: formattedPhoneNumber },
                { 
                    $push: { 
                        runs: {
                            $each: [trackingData],
                            $position: 0 
                        } 
                    },
                    $set: { lastRun: timestamp }
                }
            );
        } else {
            // Create a new document
            await responseTrackingCollection.insertOne({
                sessionId: formattedPhoneNumber,
                firstRun: timestamp,
                lastRun: timestamp,
                runs: [trackingData]
            });
        }
        
        console.log(`Tracked urgent app response for ${formattedPhoneNumber}`);
    } catch (error) {
        console.error(`Error tracking urgent response: ${error.message}`);
        // Non-blocking error
    }
}

// Function to call ChatGPT via Langchain
async function generateResponsefromData(userMessage, id) {
  try {
    id = id.startsWith("+") ? id : `+${id}`;

    //interpret the data for useful information
    let interpretation;
    try {
      interpretation = await interpretData(userMessage);
      // console.log("Interpretation", interpretation);
    } catch (error) {
      console.error("Error interpreting data:", error.message);
      interpretation = userMessage;
      console.log("Using raw message as fallback");
    }    

    const chat = new ChatOpenAI({
      openAIApiKey: process.env.OPENAI_API_KEY,
      modelName: "gpt-4o-mini",
      temperature: 1.0,
      maxTokens: 2000, // Add a token limit for the response
    }).bind({
      response_format: {
        type: "json_object",
      },
    });

    // Retrieve alerts for this session from the alert database
    const alertsCursor = await alertcollection.find({ sessionId: id });
    const alertsArray = await alertsCursor.toArray();
    const alertsText =
      alertsArray.length > 0
        ? alertsArray.map((alert) => alert.message).join("\n")
        : "none";
        
    // Retrieve personal information
    const personalInfo = await personalcollection.find({ sessionId: id }).toArray();
    const personalInfoText = personalInfo.length > 0 
      ? JSON.stringify(personalInfo.reduce((acc, curr) => {
          // Exclude MongoDB _id and sessionId from the display
          const { _id, sessionId, ...data } = curr;
          return { ...acc, ...data };
        }, {}))
      : "No personal information available";

    const memory = new BufferWindowMemory({
      k: 3, // Reduce from 5 to 3 to limit context size
      chatHistory: new MongoDBChatMessageHistory({
        collection: historycollection,
        sessionId: id,
      }),
      inputKey: "health_data",
    });

    const data = new BufferWindowMemory({
      k: 3, // Reduce from 5 to 3
      chatHistory: new MongoDBChatMessageHistory({
        collection: datacollection,
        sessionId: id,
      }),
    });

    // Limit long memory to just the most recent entries
    const longMemory = new BufferWindowMemory({
      k: 2, // Significantly reduce from 5 to 2
      chatHistory: new MongoDBChatMessageHistory({
        collection: longhistorycollection,
        sessionId: id,
      }),
    });

    // Load memory and log sizes to help diagnose issues
    const longMemoryVars = await longMemory.loadMemoryVariables({});
    const longMemoryHistory = longMemoryVars.history || "";
    
    // Create a conversation chain that retains context
    const conversationChain = new ConversationChain({
      llm: chat,
      memory: memory,
      prompt: healthDataPrompt,
    });

    const result = await conversationChain.invoke({
      health_data: interpretation,
      long_memory: longMemoryHistory,
      alerts: alertsText,
      personal: personalInfoText,
    });
    const { response: generatedResponse } = result;

    // Parse the response to JSON format
    // console.log("Middle-man", generatedResponse);
    let parsedResponse;
    try {
      parsedResponse = JSON.parse(generatedResponse);
    } catch (error) {
      console.error("Error parsing LLM response:", error);
      throw new Error("Failed to parse LLM response as JSON");
    }

    // if not urgent don't send?
    if (!parsedResponse.RESPONSE || !parsedResponse.URGENCY) {
      throw new Error("Response is missing required fields");
    } else {
      // Save the context to the data collection
      const timestamp = new Date().toISOString();
      await data.saveContext({ input: interpretation }, { output: timestamp });

      if (parsedResponse.URGENCY == "urgent") {
        const finalMessage = await reviewResponse(parsedResponse.RESPONSE);
        
        // Track the urgent message in the response tracking collection
        await trackUrgentResponse(id, finalMessage ? finalMessage : parsedResponse.RESPONSE);
        
        // Save to longMemory
        await longMemory.saveContext(
          { input: interpretation },
          { output: parsedResponse.RESPONSE }
        );

        return {
          RESPONSES: [finalMessage ? finalMessage : parsedResponse.RESPONSE],
          URGENCY: parsedResponse.URGENCY,
        };
      }
    }

    return {
      RESPONSES: [parsedResponse.RESPONSE],
      // RESPONSE: finalMessage ? finalMessage : parsedResponse.RESPONSE,
      URGENCY: parsedResponse.URGENCY,
    };
  } catch (error) {
    console.error("Error communicating with ChatGPT:", error.message);
    throw new Error("Failed to get a response from ChatGPT");
  }
}

module.exports = { generateResponsefromData };
