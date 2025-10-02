const { ChatOpenAI, OpenAIEmbeddings } = require("@langchain/openai");
const { ConversationChain } = require("langchain/chains");
const {
  PromptTemplate,
  ChatPromptTemplate,
  MessagesPlaceholder,
} = require("@langchain/core/prompts");
const { BufferMemory, BufferWindowMemory } = require("langchain/memory");
const { MongoDBChatMessageHistory } = require("@langchain/mongodb");
const { formatDocumentsAsString } = require("langchain/util/document");
const { PineconeStore } = require("@langchain/pinecone");
const { Pinecone: PineconeClient } = require("@pinecone-database/pinecone");
const {
  getPersonalDataCollection,
  getLongHistoryCollection,
  getHistoryCollection,
  getDataCollection,
  getModelCollection,
  getAlertCollection,
  getResponseTrackingCollection,
  getSummaryTrackingCollection,
} = require("./db.js");
const { DynamicTool } = require("langchain/tools");
const { MultiQueryRetriever } = require("langchain/retrievers/multi_query");
const {
  AgentExecutor,
  createOpenAIFunctionsAgent,
} = require("langchain/agents");
const {
  scheduleStatusUpdateTool,
  addTwoNumbersTool,
  generateLinePlotTool,
  updateScheduledJobTool,
  deleteScheduledJobTool,
  listScheduledJobsTool,
} = require("./agent.js");
const { parse } = require("path");
const { DateTime } = require("luxon");
require("dotenv").config();

// Initialize Pinecone client
const pinecone = new PineconeClient();

const historycollection = getHistoryCollection();
const longhistorycollection = getLongHistoryCollection();
const datacollection = getDataCollection();
const personalcollection = getPersonalDataCollection();
const modelcollection = getModelCollection();
const alertcollection = getAlertCollection();
const responseTrackingCollection = getResponseTrackingCollection();
const { promptAndModelChoice, isSummaryNew } = require("./assistants");
const { from } = require("form-data");

const prompt = ChatPromptTemplate.fromMessages([
  [
    "system",
    "You are a health assistant named Guardian Angel connected to a watch on the user's wrist",
  ],
  [
    "system",
    "These are your features, if asked: You can reply to queries through text or voice, provide actionable insights based on vitals, generate charts and trend notifications, set alerts when vitals cross thresholds, and set reminders (only hourly or daily) for medications, appointments, and daily tasks.",
  ],
  new MessagesPlaceholder("agent_scratchpad"),
  ["system", "Always answer the user's question directly and specifically."],
  [
    "system",
    "Code switch based on the user's tone and language to make them feel at ease.",
  ],
  [
    "system",
    "The user's time-zone is Asia/Karachi. Any timestamp presented to you is an ISO String. Make the necessary conversions when needed.",
  ],
  [
    "system",
    "Prioritize giving specific numbers, values, insights, and actionable advice over general statements.",
  ],
  ["system", "Do not answer queries unrelated to your purpose"],
  [
    "system",
    "NEVER ask the user to infer things themselves, tell them to monitor their own data, or visit a health professional unless urgent",
  ],
  ["system", "Return a json"],
  ["human", "{input}"],
]);

const full = `    
    - Think about this step by step and reason internally before responding.
    - Analyze all measured data equally, unless there is an obvious outlier.
    - Analyze accelerometer readings and give actionable insights.
    - Explain the data clearly and simply—describe what the numbers mean instead of telling the user how to interpret them.
    - Use and mention *all* the vital sign data at your disposal, including heart rate, blood oxygen saturation, body and ambient temperature, and activity.
    - Use specific examples or ranges from the vital signs data when relevant to make the response more specific to the user.
    - If the user asks to generate a graph, you must provide indices of outliers and refer to them explicitly in your response.
    - Identify and highlight any outliers or surprising patterns in the user's activity.`;

const half = `- Answer the user's query in a concise and informative manner.`;

const inputPrompt = new PromptTemplate({
  inputVariables: [
    "chat_history",
    "history",
    "input",
    "data",
    "personal",
    "phone_number",
    "filler",
    "time",
  ],
  template: `
    User's Phone Number (for schedueling messages)
    <Phone Number>{phone_number}</Phone Number>

    Chat History:
    <Chat History>{chat_history}</Chat History>

    About the User:
    <About>{personal}</About>

    Responses previously marked as Urgent:
    <History>:\n{history}\n</History>

    Vital Signs Data:
    <Data>{data}</Data>
    
    Query:
    <Query>:\n{input}\n</Query>

    The current day and time is:
    <Time>{time}</Time>
    
    Task:
    {filler}
    - The response should typically have two messages. Use one if the response is brief and self-contained. Use three only if it improves clarity.
      For example:
      - First message must contain the response to the question
      - Second message (only if necessary) could provide specific analysis
      - Third message (only if necessary) could contain an overall summary
    - Within each message, use concise bullet points (you may represent bullets as emojis). Bullets *must* be separated by literal carriage returns, *not* newlines.
    - Each message should be self-contained and meaningful on its own, while still relating to the overall response.
    - Determine urgency solely based on the analysis of the Vital Signs Data:
        - Mark "urgent" if severe symptoms, mental health crises, or life-threatening conditions are mentioned.
        - Otherwise, mark as "not urgent."
    - **Do not** schedule anything unless the user *explicitly* asks you to.
    - Flag the response as personal if the user has shared details about their personality, like their age, name, gender, height, weight, etc. 
      Do *not* consider information you already have.
    - Incorporate the shared personal information into the response. For example, if you know the user's name, start with "Hi, [name]!".
    - Return the response in a JSON format with the following keys enclosed in double quotes:
        - "PERSONAL": If personal info is shared, return a JSON object with appropriate fields (name, age, gender, height, weight, etc.), 
          otherwise return "none". For example: {{"name": "John", "age": 35}} or "none"
        - "IMAGE": Either "none" or the file path of the generated image.
        - "URGENCY": Either "urgent" or "not urgent."
        - "RESPONSES": An array of messages.
        - "QUESTIONS": ***Only if absolutely required***, provide exactly two numbered follow-up questions that would be valuable for the user to ask the chatbot. Format as ["Question 1", "Question 2"]. Questions should be specific, add substantial value, and directly relate to the conversation topic.
            Return "none" if no follow up questions are necessary e.g. when:
            - The user is simply greeting (e.g., "Hello", "Hi")
            - The user is asking for general updates (e.g., "What's new?")
            - The conversation doesn't naturally warrant follow-up questions
            - The potential follow-ups would be generic or low-value
  `,
});

function rewriteQuestion(i, q) {
  if (q.includes(`Question ${i + 1}:`)) {
    return q;
  }
  return `Question ${i + 1}: ${q}`;
}

/**
 * Get the most recent reminder summary for a user
 * @param {string} sessionId - The user's session ID
 * @returns {Promise<{lastSummary: string, skipCount: number}>} - The last summary and skip count
 */
async function getLastReminderSummary(sessionId) {
  try {
    // Get the summary tracking collection
    const summaryCollection = getSummaryTrackingCollection();

    // Find the user's summary tracking document
    const summaryDoc = await summaryCollection.findOne({ sessionId });

    if (!summaryDoc) {
      return { lastSummary: null, skipCount: 0 };
    }

    return {
      lastSummary: summaryDoc.lastSummary,
      skipCount: summaryDoc.skipCount || 0,
      lastSent: summaryDoc.lastSent,
    };
  } catch (error) {
    console.error(`Error retrieving last reminder summary: ${error.message}`);
    return { lastSummary: null, skipCount: 0 };
  }
}

/**
 * Save a summary to the tracking collection
 * @param {string} sessionId - The user's session ID
 * @param {string} summary - The summary text
 * @param {boolean} wasSent - Whether the summary was sent to the user
 * @param {number} skipCount - The current skip count
 */
async function trackSummary(sessionId, summary, wasSent, skipCount = 0) {
  try {
    const summaryCollection = getSummaryTrackingCollection();

    // Check if a document for this session already exists
    const updateData = {
      currentSummary: summary,
      lastUpdated: new Date(),
    };

    // If the summary was sent, update lastSummary and reset skipCount
    if (wasSent) {
      updateData.lastSummary = summary;
      updateData.skipCount = 0;
      updateData.lastSent = new Date();
    } else {
      // Increment skipCount if summary was skipped
      updateData.skipCount = skipCount + 1;
    }

    // Update or create the document
    await summaryCollection.updateOne(
      { sessionId },
      { $set: updateData },
      { upsert: true }
    );
  } catch (error) {
    console.error(`Error tracking summary: ${error.message}`);
  }
}

// Function to call ChatGPT via Langchain
async function generateResponse(
  userMessage,
  id,
  fromReminder = false,
  followUp = false
) {
  try {
    // Id starts with + sign
    id = id.startsWith("+") ? id : `+${id}`;

    // Track the start of this function run
    const runStart = new Date();
    const runTimestamp = DateTime.now()
      .setZone("Asia/Karachi")
      .toFormat("yyyy-MM-dd HH:mm:ss");
    let isNudgeMessage = false;
    let selectedModel = "unknown";
    let selectedPrompt = "unknown";

    if (userMessage.toLowerCase().includes("alert me")) {
      await alertcollection.insertOne({
        sessionId: id,
        message: userMessage,
        timestamp: new Date().toISOString(),
      });

      const responseData = {
        PERSONAL: "none",
        IMAGE: "none",
        URGENCY: "not urgent",
        RESPONSES: [
          "Got it! I'll keep an eye out and alert you if that happens!",
        ],
        QUESTIONS: "none",
      };

      // Track this function run for alerts
      await trackResponseRun(
        id,
        responseData,
        userMessage,
        fromReminder,
        followUp,
        runTimestamp,
        isNudgeMessage,
        "none",
        "alert"
      );

      return responseData;
    }

    //  initializes a Pinecone vector store for retrieving relevant documents using embeddings.
    const vectorStore = await PineconeStore.fromExistingIndex(
      new OpenAIEmbeddings({
        apiKey: process.env.OPENAI_API_KEY,
        model: "text-embedding-3-small",
      }),
      {
        pineconeIndex: pinecone.Index(process.env.PINECONE_INDEX_NAME),
        maxConcurrency: 5,
      }
    );

    // Create the retriever -fetches top 2 most similar docs
    const retriever = vectorStore.asRetriever({
      k: 2,
    });

    const vitalSignsRetrievalTool = new DynamicTool({
      name: "retrieveVitals",
      description:
        "Takes an integer and returns that many instances of previously recorded vital sign information. (approximetely 25/day)",
      func: async (k) => {
        const data = new BufferWindowMemory({
          k: k,
          chatHistory: new MongoDBChatMessageHistory({
            collection: datacollection,
            sessionId: id,
          }),
        });

        const vitals = (await data.loadMemoryVariables({})).history;
        return vitals;
      },
    });

    const currentTimeTool = new DynamicTool({
      name: "getCurrentTime",
      description: "Returns the current date and time in ISO format",
      func: async (k) => {
        return DateTime.now().setZone("Asia/Karachi").toISO();
      },
    });

    const memory = new BufferWindowMemory({
      k: 1,
      chatHistory: new MongoDBChatMessageHistory({
        collection: historycollection,
        sessionId: id,
      }),
    });

    const lastMessages = (await memory.loadMemoryVariables({})).history;
    if (
      userMessage.toLowerCase().includes("answer question 1") ||
      userMessage.toLowerCase().includes("answer question 2")
    ) {
      // extract question and replace
      const questionNumber = userMessage
        .toLowerCase()
        .includes("answer question 1")
        ? 0
        : 1;
      const lastMsg = [
        ...lastMessages.matchAll(/AI:\s*(.*?)(?=\nHuman:|\n*$)/gs),
      ][0][1];
      // console.warn(lastMsg);
      if (lastMsg.length > 0) {
        console.log("Extracted last AI message:");
        console.log(lastMsg);
        const question = [...lastMsg.matchAll(/Question \d+: (.*)/g)].map(
          (match) => match[1].trim()
        )[questionNumber];
        console.log("Extracted  Question : ");
        console.log(question);

        if (question && question.trim() !== "") {
          userMessage = question;
          console.log("Selected Question:");
          console.log(userMessage);
        }
      }
    } else {
      console.log("User Message:");
      console.log(userMessage);
    }

    const data = new BufferWindowMemory({
      k: 10,
      chatHistory: new MongoDBChatMessageHistory({
        collection: datacollection,
        sessionId: id,
      }),
    });

    const memoryVariables = (await data.loadMemoryVariables({})).history;
    console.log(
      "Memory Variables:",
      memoryVariables == "",
      typeof memoryVariables
    );

    if (memoryVariables == "") {
      console.log(id, "Proceeding with No memory variables");
      if (fromReminder) {
        console.log(id, " Proceeding from Reminder");
        // Get a random nudge message to encourage watch usage
        // Only send nudges during daytime hours
        if (!isDaytimeHours()) {
          const responseData = {
            PERSONAL: "none",
            IMAGE: "none",
            URGENCY: "not urgent",
            RESPONSES: ["<DO NOT SEND>"],
            QUESTIONS: "none",
          };

          // Track this function run
          await trackResponseRun(
            id,
            responseData,
            userMessage,
            fromReminder,
            followUp,
            runTimestamp,
            false,
            "none",
            "no_send_night"
          );

          return responseData;
        }
        const nudgeMessage = getRandomNudgeMessage();
        isNudgeMessage = true;

        const responseData = {
          PERSONAL: "none",
          IMAGE: "none",
          URGENCY: "not urgent",
          RESPONSES: [nudgeMessage],
          QUESTIONS: "none",
        };

        // Track this nudge message
        await trackResponseRun(
          id,
          responseData,
          userMessage,
          fromReminder,
          followUp,
          runTimestamp,
          isNudgeMessage,
          "none",
          "nudge"
        );

        return responseData;
      } else {
        console.log(id, " Proceeding from elsewhere");
        userMessage = `There is NO AVAILABLE DATA ON THIS USER. DO NOT MAKE ANY ASSUMPTIONS. Original query: ${userMessage}`;
      }
    }

    // fetch the latest timestamp from AI messages
    const aiMatches = memoryVariables.match(/AI: ([\d-T:.Z]+)/g);
    const aiMessages = aiMatches
      ? aiMatches.map((match) => match.replace("AI: ", ""))
      : [];

    const latestTimestamp =
      aiMessages.length > 0
        ? new Date(Math.max(...aiMessages.map((t) => Date.parse(t))))
        : new Date();
    const currentTimestamp = new Date();

    console.warn(
      "Latest Timestamp ",
      latestTimestamp.toLocaleString(),
      " Current Timestamp: ",
      currentTimestamp.toLocaleString()
    );

    // Calculate time difference in hours and days
    const hoursDifference =
      (currentTimestamp - latestTimestamp) / (1000 * 60 * 60);
    const daysDifference = hoursDifference / 24;

    // Check if this is an automated reminder
    if (fromReminder) {
      console.log(
        id,
        `Data age: ${daysDifference.toFixed(2)} days (${hoursDifference.toFixed(
          2
        )} hours)`
      );

      // If data is more than 4 days old, stop sending messages
      if (daysDifference > 4) {
        console.log(id, "It's been more than 4 days");
        const responseData = {
          PERSONAL: "none",
          IMAGE: "none",
          URGENCY: "not urgent",
          RESPONSES: ["<DO NOT SEND>"],
          QUESTIONS: "none",
        };

        // Track this function run
        await trackResponseRun(
          id,
          responseData,
          userMessage,
          fromReminder,
          followUp,
          runTimestamp,
          isNudgeMessage,
          "none",
          "no_send_old_data"
        );

        return responseData;
      }

      // Only send messages during daytime hours
      if (!isDaytimeHours()) {
        console.log("It's not daytime");
        const responseData = {
          PERSONAL: "none",
          IMAGE: "none",
          URGENCY: "not urgent",
          RESPONSES: ["<DO NOT SEND>"],
          QUESTIONS: "none",
        };

        // Track this function run
        await trackResponseRun(
          id,
          responseData,
          userMessage,
          fromReminder,
          followUp,
          runTimestamp,
          isNudgeMessage,
          "none",
          "no_send_night"
        );

        return responseData;
      }

      // If data is less than a day old, proceed normally without nudging
      if (daysDifference < 1) {
        // Let the normal flow continue - don't return a nudge message
      } else {
        // Implementation of graduated nudging frequency for data older than 1 day
        let shouldSendMessage = false;

        if (daysDifference <= 2) {
          // 1-2 days old: nudge every 4 hours
          shouldSendMessage = hoursDifference % 4 < 1;
          console.log(
            id,
            "The data is 1-2 days old, 4 hour interval",
            shouldSendMessage
          );
        } else {
          // 2-4 days old: nudge every 8 hours
          console.log(
            id,
            "The data is 2-4 days old, 8 hour interval",
            shouldSendMessage
          );
          shouldSendMessage = hoursDifference % 8 < 1;
        }

        if (!shouldSendMessage) {
          console.log(id, "Not sending a nudge message bcs of the variable");
          const responseData = {
            PERSONAL: "none",
            IMAGE: "none",
            URGENCY: "not urgent",
            RESPONSES: ["<DO NOT SEND>"],
            QUESTIONS: "none",
          };

          // Track this function run
          await trackResponseRun(
            id,
            responseData,
            userMessage,
            fromReminder,
            followUp,
            runTimestamp,
            isNudgeMessage,
            "none",
            "no_send_frequency"
          );

          return responseData;
        }

        // Send a nudge message if it's time based on the graduated schedule
        const nudgeMessage = getRandomNudgeMessage();
        isNudgeMessage = true;

        const responseData = {
          PERSONAL: "none",
          IMAGE: "none",
          URGENCY: "not urgent",
          RESPONSES: [nudgeMessage],
          QUESTIONS: "none",
        };

        // Track this nudge message
        await trackResponseRun(
          id,
          responseData,
          userMessage,
          fromReminder,
          followUp,
          runTimestamp,
          isNudgeMessage,
          "none",
          "nudge"
        );

        return responseData;
      }
    }

    const { choice, model } = await promptAndModelChoice(userMessage);
    let chat;
    try {
      switch(model) {
      case "gpt-4o-mini":
      case "gpt-4-1106-preview":
      case "gpt-4o":
      case "o3-mini-2025-01-31":
      case "o1-2024-12-17":
        chat = new ChatOpenAI({
        openAIApiKey: process.env.OPENAI_API_KEY,
        modelName: model,
        temperature: 1.1,
        }).bind({
        response_format: {
          type: "json_object",
        },
        });
        break;
      default:
        // Default to gpt-4o-mini if model is not recognized
        console.log(`Model "${model}" not recognized, defaulting to gpt-4o-mini`);
        chat = new ChatOpenAI({
        openAIApiKey: process.env.OPENAI_API_KEY,
        modelName: "gpt-4o-mini",
        temperature: 1.1,
        }).bind({
        response_format: {
          type: "json_object",
        },
        });
      }
    } catch (error) {
      console.error(`Error initializing chat with model ${model}:`, error);
      chat = new ChatOpenAI({
      openAIApiKey: process.env.OPENAI_API_KEY,
      modelName: "gpt-4o-mini",
      temperature: 1.1,
      }).bind({
      response_format: {
        type: "json_object",
      },
      });
    }
    // Store the selected model and prompt for tracking
    selectedModel = model;
    selectedPrompt = choice ? "full" : "half";
    // console.log(choice, typeof(choice), model)
    const filler = choice ? full : half || half;
    // console.log(filler)

    // const modelInformation = new BufferMemory({
    //   chatHistory: new MongoDBChatMessageHistory({
    //     collection: modelcollection,
    //     sessionId: id,
    //   }),
    // });
    try {
      const chat = new ChatOpenAI({
        openAIApiKey: process.env.OPENAI_API_KEY,
        // modelName: "gpt-4o-mini",
        modelName: model,
        temperature: 1.1,
        // topP: 0.9,
      }).bind({
        response_format: {
          type: "json_object",
        },
      });
    } catch (error) {
      const chat = new ChatOpenAI({
        openAIApiKey: process.env.OPENAI_API_KEY,
        modelName: "gpt-4o-mini",
        // modelName: model,
        temperature: 1.1,
        // topP: 0.9,
      }).bind({
        response_format: {
          type: "json_object",
        },
      });
    }

    // const retrievedDocs = formatDocumentsAsString(
    //   await retriever.invoke(userMessage)
    // );

    // Create the multi-query retriever
    const multiQueryRetriever = MultiQueryRetriever.fromLLM({
      llm: chat,
      retriever: retriever,
      verbose: false,
    });

    const retrievalTool = new DynamicTool({
      name: "retrieveDocuments",
      description:
        "Takes a search string as input and retrieves context from documents using similarity search",
      func: async (userMessage) => {
        // const documents = await retriever.invoke(userMessage);
        const documents = await multiQueryRetriever.invoke(
          userMessage + "json"
        );
        return formatDocumentsAsString(documents);
      },
    });

    // const personalInformation = new BufferMemory({
    //   chatHistory: new MongoDBChatMessageHistory({
    //     collection: personalcollection,
    //     sessionId: id,
    //   }),
    // });

    const longMemory = new BufferWindowMemory({
      k: 5,
      chatHistory: new MongoDBChatMessageHistory({
        collection: longhistorycollection,
        sessionId: id,
      }),
    });

    const availableFunctions = fromReminder
      ? [
          // Provide minimal tools when responding to automated reminders
          // scheduleStatusUpdateTool,
          vitalSignsRetrievalTool,
          addTwoNumbersTool,
          generateLinePlotTool,
          currentTimeTool,
          // updateScheduledJobTool,
          // deleteScheduledJobTool,
          // listScheduledJobsTool,
        ]
      : [
          // Full set of tools for normal user interactions
          scheduleStatusUpdateTool,
          // retrievalTool,
          vitalSignsRetrievalTool,
          addTwoNumbersTool,
          generateLinePlotTool,
          currentTimeTool,
          updateScheduledJobTool,
          deleteScheduledJobTool,
          listScheduledJobsTool,
        ];

    // Create the agent
    const agent = await createOpenAIFunctionsAgent({
      llm: chat,
      tools: availableFunctions,
      prompt,
    });

    // Create the executor
    const agentExecutor = new AgentExecutor({
      agent,
      tools: availableFunctions,
      verbose: false,
      maxIterations: 10,
    });

    //  // Retrieve alerts for this session from the alert database
    // const alertsCursor = await alertcollection.find({ sessionId: id });
    // const alertsArray = await alertsCursor.toArray();
    // const alertsText =
    //   alertsArray.length > 0
    //     ? alertsArray.map((alert) => alert.message).join("\n")
    //     : "none";

    const personalCollection = getPersonalDataCollection();

    // Replace the existing personal information implementation
    const personalInfo = await personalCollection
      .find({ sessionId: id })
      .toArray();
    const personalInfoText =
      personalInfo.length > 0
        ? JSON.stringify(
            personalInfo.reduce((acc, curr) => {
              // Exclude MongoDB _id and sessionId from the display
              const { _id, sessionId, ...data } = curr;
              return { ...acc, ...data };
            }, {})
          )
        : "No personal information available";

    const input = await inputPrompt.format({
      input: userMessage,
      chat_history: lastMessages,
      history: (await longMemory.loadMemoryVariables({})).history,
      personal: personalInfoText,
      data: memoryVariables,
      phone_number: id,
      filler: filler,
      time: DateTime.now()
        .setZone("Asia/Karachi")
        .toLocaleString(DateTime.DATETIME_FULL),
    });

    // try {
    // console.log("id");
    // console.log(id);
    // console.log((await data.loadMemoryVariables({})).history);
    // } catch (error) {
    //   console.error(error);
    // }

    const result = await agentExecutor.invoke({
      input: input,
    });

    let output;
    try {
      output = JSON.parse(result.output);
      console.log(output);
    } catch (error) {
      console.error("Failed to parse JSON response:", error);
      // Return appropriate error message based on context
      const responseData = {
        PERSONAL: "none",
        IMAGE: "none",
        URGENCY: "not urgent",
        RESPONSES: [
          fromReminder
            ? "I was unable to generate a summary at this time. Please try again later."
            : "I'm sorry, I was unable to process your query at this time. Please try again.",
        ],
        QUESTIONS: "none",
      };

      // Track this error response
      await trackResponseRun(
        id,
        responseData,
        userMessage,
        fromReminder,
        followUp,
        runTimestamp,
        isNudgeMessage,
        selectedModel,
        selectedPrompt,
        "error_parsing"
      );

      return responseData;
    }

    // Format questions into the specified string
    if (output.QUESTIONS !== "none") {
      output.QUESTIONS = output.QUESTIONS.map((q, i) =>
        rewriteQuestion(i, q)
      ).join("\r");
    }

    // Replace newlines with carriage returns in responses
    output.RESPONSES = output.RESPONSES.map((response) =>
      response.replace(/\n/g, "\r")
    );

    // Handle summary difference checking for automated reminders
    if (fromReminder) {
      console.log("Automated message detected");
      try {
        // Get the last reminder summary and skip count
        const { lastSummary, skipCount } = await getLastReminderSummary(id);

        // Maximum number of times to skip similar summaries before sending anyway
        const MAX_SKIP_COUNT = 3;

        // Current summary text from all responses combined
        const newSummary = output.RESPONSES.join(" ");

        // If this is not the first summary (lastSummary exists)
        if (lastSummary) {
          console.log(id, "Checking if summary is different from previous");

          // Check if we should force-send due to skip count
          if (skipCount >= MAX_SKIP_COUNT) {
            console.log(id, `Forcing summary after ${skipCount} skips`);
            await trackSummary(id, newSummary, true, 0); // Reset skip count

            console.log(id, "Sending forced summary after multiple skips");
            // Continue with normal flow - the summary will be sent
          } else {
            // Compare summaries using the summaryDifference assistant
            const comparisonData = `
              <OLD_SUMMARY>${lastSummary}</OLD_SUMMARY>
              <NEW_SUMMARY>${newSummary}</NEW_SUMMARY> 
              Is the new summary significantly different?`;

            console.log(comparisonData);

            const isDifferent = await isSummaryNew(comparisonData);
            console.log("The output of isSummaryNew", isDifferent);

            if (!isDifferent) {
              console.log(
                id,
                `Skipping similar summary (skip count: ${skipCount + 1})`
              );

              // Update tracking but don't send
              await trackSummary(id, newSummary, false, skipCount);

              const skipResponseData = {
                PERSONAL: "none",
                IMAGE: "none",
                URGENCY: "not urgent",
                RESPONSES: ["<DO NOT SEND>"],
                QUESTIONS: "none",
              };

              // Track this function run
              await trackResponseRun(
                id,
                skipResponseData,
                userMessage,
                fromReminder,
                followUp,
                runTimestamp,
                isNudgeMessage,
                selectedModel,
                "similar_summary_skipped"
              );

              return skipResponseData;
            }

            // If the summary is different, proceed to send it
            console.log(id, "Sending new summary (different from previous)");
            await trackSummary(id, newSummary, true);
          }
        } else {
          // First time sending a summary for this user
          console.log(id, "Sending first summary to user");
          await trackSummary(id, newSummary, true);
        }
      } catch (error) {
        console.error(`Error in summary difference check: ${error.message}`);
        // If there's an error in the comparison process, continue with sending
        // the summary to ensure the user gets a response rather than nothing
      }
    }

    // Handle personal information storage
    if (output.PERSONAL !== "none") {
      try {
        const personalData =
          typeof output.PERSONAL === "string"
            ? JSON.parse(output.PERSONAL)
            : output.PERSONAL;

        // First check if a document with this sessionId already exists
        const existingDoc = await personalCollection.findOne({ sessionId: id });

        if (existingDoc) {
          // Update existing document with new fields
          await personalCollection.updateOne(
            { sessionId: id },
            { $set: personalData }
          );
        } else {
          // Create new document with sessionId and personal data
          await personalCollection.insertOne({
            sessionId: id,
            ...personalData,
          });
        }

        console.log(`Updated personal information for ${id}:`, personalData);
      } catch (error) {
        console.error("Error storing personal information:", error);
      }
    }

    // if (output.PERSONAL !== "none") {
    //   await personalInformation.saveContext(
    //     { input: output.PERSONAL },
    //     { output: new Date().toISOString() }
    //   );
    // }

    // Save input/output in memory as chat history
    await memory.saveContext(
      { input: userMessage },
      {
        output:
          output.RESPONSES.join("\r") +
          (output.QUESTIONS !== "none" ? "\r" + output.QUESTIONS : ""),
      }
    );

    // await modelInformation.saveContext(
    //   { input: userMessage },
    //   { output: model }
    // );

    if (output.URGENCY == "urgent") {
      await longMemory.saveContext(
        { input: userMessage }, // Human input.
        { output: output.RESPONSES.join("\r") } // AI response.
      );
    }

    // Track this successful function run
    await trackResponseRun(
      id,
      output,
      userMessage,
      fromReminder,
      followUp,
      runTimestamp,
      isNudgeMessage,
      selectedModel,
      selectedPrompt
    );

    return output;
  } catch (error) {
    console.error("Error communicating with ChatGPT:", error.message);

    // Track this error function run
    try {
      const errorResponseData = {
        PERSONAL: "none",
        IMAGE: "none",
        URGENCY: "not urgent",
        RESPONSES: [
          "I'm sorry, I encountered an error while processing your request.",
        ],
        QUESTIONS: "none",
      };

      await trackResponseRun(
        id,
        errorResponseData,
        userMessage,
        fromReminder,
        followUp,
        DateTime.now().setZone("Asia/Karachi").toFormat("yyyy-MM-dd HH:mm:ss"),
        false,
        "error",
        "error",
        error.message
      );
    } catch (trackingError) {
      console.error("Error tracking function failure:", trackingError.message);
    }

    throw new Error("Failed to get a response from ChatGPT");
  }
}

/**
 * Track each run of the generateResponse function
 */
async function trackResponseRun(
  sessionId,
  responseData,
  userQuery,
  isFromReminder,
  isFollowUp,
  timestamp,
  isNudge,
  model,
  promptType,
  status = "success"
) {
  try {
    // Create a tracking record for this run
    const trackingData = {
      sessionId,
      timestamp,
      userQuery,
      responseData,
      metadata: {
        isFromReminder,
        isFollowUp,
        isNudge,
        model,
        promptType,
        status,
        executionTime: new Date().getTime() - new Date().getTime(), // This will usually be 0, but it's a placeholder
      },
    };

    // Check if a document for this session already exists
    const existingDoc = await responseTrackingCollection.findOne({ sessionId });

    if (existingDoc) {
      // Update the existing document by adding this run to the runs array
      await responseTrackingCollection.updateOne(
        { sessionId },
        {
          $push: {
            runs: {
              $each: [trackingData],
              $position: 0, // Insert at the beginning of the array (most recent first)
            },
          },
          $set: { lastRun: timestamp },
        }
      );
    } else {
      // Create a new document with the first run
      await responseTrackingCollection.insertOne({
        sessionId,
        firstRun: timestamp,
        lastRun: timestamp,
        runs: [trackingData],
      });
    }

    console.log(`Tracked response for ${sessionId} at ${timestamp}`);
  } catch (error) {
    // We don't want to fail the main function if tracking fails
    console.error(`Error tracking response run: ${error.message}`);
  }
}

// Function to check if current time is within daytime hours (8 AM to 10 PM)
function isDaytimeHours() {
  const now = DateTime.now().setZone("Asia/Karachi");
  const hour = now.hour;
  return hour >= 6 && hour < 24; // Between 6 AM and 12 PM
}

// Function to get a random nudge message encouraging watch usage
function getRandomNudgeMessage() {
  const nudgeMessages = [
    "Wearing your watch helps me provide personalized health insights just for you!",
    "I can offer tailored health recommendations when you wear your watch regularly.",
    "Your watch data enables me to create customized wellness insights for your specific needs.",
    "For personalized health analysis, wearing your watch regularly makes all the difference!",
    "I'm most helpful when I have your watch data to create insights unique to your health patterns.",
    "Unlock personalized health guidance by wearing your watch more consistently.",
    "Regular watch usage helps me understand your unique health trends and provide better support.",
    "Want personalized health insights? Wearing your watch regularly is the key!",
    "Your watch collects valuable data that helps me tailor recommendations specifically for you.",
    "The more you wear your watch, the more personalized your health insights become!",
  ];

  return nudgeMessages[Math.floor(Math.random() * nudgeMessages.length)];
}

// Export the functions for use in server.js
module.exports = { generateResponse };
