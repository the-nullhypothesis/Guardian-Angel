const axios = require("axios");
const FormData = require("form-data");
const fs = require('fs');
const { generateResponse } = require("./prompt_generator");
const { schedulePersonalInfoCollection, scheduleHourlySummary } = require("./personalInfoManager");

async function sendMessage(data) {
  if (data?.text?.body == "<DO NOT SEND>") {
    return { success: false, message: "Message not sent due to <DO NOT SEND> flag" };
  }

  const config = {
    method: "post",
    url: `https://graph.facebook.com/${process.env.VERSION}/${process.env.PHONE_NUMBER_ID}/messages`,
    headers: {
      Authorization: `Bearer ${process.env.ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    data: data,
  };

  try {
    const response = await axios(config);
    return response.data;
  } catch (error) {
    console.error("Error sending message:", error.message);
    throw error;
  }
}

async function sendTemplate(template = "api_test", recipient, message = null) {
  if (message == "<DO NOT SEND>") {
    console.log("<DO NOT SEND> detected, skipping message send");
    return { success: false, message: "Message not sent due to <DO NOT SEND> flag" };
  }
  console.log(recipient);
  const config = {
    method: "post",
    url: `https://graph.facebook.com/${process.env.VERSION}/${process.env.PHONE_NUMBER_ID}/messages`,
    headers: {
      Authorization: `Bearer ${process.env.ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    data: {
      messaging_product: "whatsapp",
      to: recipient,
      type: "template",
      template: { name: template, language: { code: "en" } },
    },
  };

  if ((template == "llm_message" || template == "llm_message_2") && message !== null) {
    config.data.template.components = [
      {
        type: "body",
        parameters: [{ type: "text", text: message }],
      },
    ];
  }

  if (template == "api_test") {
    try {
      // Use scheduleHourlySummary instead of generateResponse
      await scheduleHourlySummary(recipient);
      // Schedule daily personal information collection at 2:30 PM
      await schedulePersonalInfoCollection(recipient);
      console.log(`Hourly summaries and personal information collection scheduled for ${recipient}`);
    } catch (error) {
      console.error(`Failed to schedule services: ${error.message}`);
      // Continue with sending template even if scheduling fails
    }
  }

  console.log("Sending");
  try {
    const response = await axios(config);
    return response.data; // Return only the response data
  } catch (error) {
    console.error("API Error Details:", error?.message || error?.response?.data || error);
    console.log("Debugging info:", template, message, recipient);
    console.error("Error sending message:", error.message);
    throw error; // Rethrow to handle in calling function
  }
}

async function sendImage(phoneNumber, description, outputPath) {
  try {
    if (description == "<DO NOT SEND>") {
      return "Message not sent due to <DO NOT SEND> flag";
    }

    console.log("Output path:", outputPath);

    // Upload image to WhatsApp Cloud API
    const formData = new FormData();
    formData.append("messaging_product", "whatsapp");
    formData.append("file", fs.createReadStream(outputPath));

    const uploadResponse = await axios.post(
      `https://graph.facebook.com/${process.env.VERSION}/${process.env.PHONE_NUMBER_ID}/media`,
      formData,
      {
        headers: {
          ...formData.getHeaders(),
          Authorization: `Bearer ${process.env.ACCESS_TOKEN}`,
        },
      }
    );

    const mediaId = uploadResponse.data.id;
    console.log("Media uploaded successfully with ID:", mediaId);

    // Send image via WhatsApp
    const messageResponse = await axios.post(
      `https://graph.facebook.com/${process.env.VERSION}/${process.env.PHONE_NUMBER_ID}/messages`,
      {
        messaging_product: "whatsapp",
        to: phoneNumber,
        type: "image",
        image: {
          id: mediaId,
          caption: description,
        },
      },
      {
        headers: {
          Authorization: `Bearer ${process.env.ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
      }
    );

    console.log("Image sent successfully with message ID:", messageResponse.data.messages[0].id);

    // Clean up the local file
    fs.unlinkSync(outputPath);
    console.log("Temporary file deleted:", outputPath);

    return `Image sent successfully to ${phoneNumber}. Message ID: ${messageResponse.data.messages[0].id}`;
  } catch (error) {
    console.error("Error sending image:", error.response?.data || error.message);
    throw new Error(`Failed to send image: ${error.message}`);
  }
}

module.exports = { sendImage, sendMessage, sendTemplate };
