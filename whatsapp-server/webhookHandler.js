const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { sendMessage, sendTemplate, sendImage } = require('./messageHandler'); // Import sendMessage function from messageHandler
const { generateResponse } = require('./prompt_generator.js'); // Make sure to import your response generation logic here
const OpenAI = require('openai'); // Assuming you will use OpenAI for transcription

const processedMessages = new Set();

async function processWhatsappMessage(body) {
    try {
        const waId = "+" + body.entry[0].changes[0].value.contacts[0].wa_id;
        const message = body.entry[0].changes[0].value.messages[0];
        let messageBody;

        let isFollowUp = false;

        console.log(message.type)

        // Check if the message is a voice note (audio)
        if (message.type === 'audio') {
            const mediaId = message.audio.id;
            
            if (processedMessages.has(mediaId)) {
                console.log("Duplicate message detected, skipping processing.");
                return;
            }
            processedMessages.add(mediaId);

            const audioUrl = await getMediaUrl(mediaId);

            console.log("Obtained media url: ", mediaId, audioUrl)

            // Download the audio file
            const filePath = await downloadMedia(audioUrl, mediaId);

            console.log("Downloaded the audio message: ", filePath)

            // Transcribe the audio to text
            messageBody = await transcribeAudio(filePath);

            console.log("Transcribed audio message: ", messageBody)

            // Optionally delete the file after transcription
            fs.unlinkSync(filePath);

            console.log("Deleted the audio message: ", filePath)

        } else if (message.type === 'button') {
            const buttonPayload = message.button?.text;
            isFollowUp = true;
            // get original message from context, do some processing and extract the message?

            // console.log('Button payload:', buttonPayload);
            messageBody = buttonPayload; 
        } else if (message.type === 'text') {
            messageBody = message.text.body;
        } else {
            console.log('Unsupported message type:', message.type);
            return;
        }

        console.log("PROCESSING MESSAGE", messageBody, waId);

        // Process the message
        const response = await generateResponse(messageBody, waId, false, isFollowUp);
        console.log("Response", response.RESPONSES);
        
        // potentially, add a check if questions apply and if not, send a diff template without them

        if (response.IMAGE !== "none") {
            // Send first message with image
            const msgres = await sendImage(waId, response.RESPONSES[0], response.IMAGE);
            console.log(msgres);
            
            // Send any remaining messages in the RESPONSES array
            for (let i = 1; i < response.RESPONSES.length; i++) {
                await new Promise(resolve => setTimeout(resolve, 500)); // 500ms delay
                await sendTemplate("llm_message_2", waId, response.RESPONSES[i]);
            }
            
            // Send follow-up questions if available
            if (response.QUESTIONS !== "none") {
                await new Promise(resolve => setTimeout(resolve, 2000)); // 2 second delay
                const questions = "Here are two follow-up questions you can ask:\r" + response.QUESTIONS;
                await sendTemplate("llm_message", waId, questions);
            }
        }
        else {
            // Send each message in the RESPONSES array
            for (let i = 0; i < response.RESPONSES.length; i++) {
                await sendTemplate("llm_message_2", waId, response.RESPONSES[i]);
                await new Promise(resolve => setTimeout(resolve, 500)); // 500ms delay
            }
            
            // Send follow-up questions if available
            if (response.QUESTIONS !== "none") {
                await new Promise(resolve => setTimeout(resolve, 2000)); // 2 second delay
                const questions = "Here are two follow-up questions you can ask:\r" + response.QUESTIONS;
                await sendTemplate("llm_message", waId, questions);
            }
        }

        // Prepare data to send a response
        // const data = {
        //     "messaging_product": "whatsapp",
        //     "preview_url": false,
        //     "recipient_type": "individual",
        //     "to": waId,
        //     "type": "text",
        //     "text": {
        //         "body": await response.RESPONSE
        //     }
        // };

        // Call sendMessage directly here
        // await sendMessage(data);
    } catch (error) {
        console.error('Error processing WhatsApp message:', error.message);
    }
}
// Function to get media URL from WhatsApp
async function getMediaUrl(mediaId) {
    const config = {
        method: 'get',
        url: `https://graph.facebook.com/${process.env.VERSION}/${mediaId}`,
        headers: {
            'Authorization': `Bearer ${process.env.ACCESS_TOKEN}`
        }
    };

    try {
        const response = await axios(config);
        return response.data.url;
    } catch (error) {
        console.error('Error fetching media URL:', error.message);
        throw error;
    }
}

// Function to download media (audio file)
async function downloadMedia(url, mediaId) {
    try {
        const response = await axios.get(url, {
            headers: {
                Authorization: `Bearer ${process.env.ACCESS_TOKEN}`,
                Accept: 'audio/mp3',
            },
            responseType: 'arraybuffer',
        });

        const fileName = `${mediaId}.mp3`; // Change the extension as needed
        const filePath = path.join(__dirname, fileName); // Construct file path

        fs.writeFileSync(filePath, response.data, 'binary');
        return filePath;
    } catch (error) {
        console.error("Error downloading media:", error);
        throw new Error("An error occurred while downloading the media.");
    }
}

// Function to transcribe audio (use your speech-to-text API)
async function transcribeAudio(filePath) {
    try {
        // Initialize the OpenAI client inside the function
        const openai = new OpenAI({
            apiKey: process.env.OPENAI_API_KEY,
        });

        const transcription = await openai.audio.transcriptions.create({
            file: fs.createReadStream(filePath),
            model: "whisper-1",
        });
        console.log(transcription);
        return transcription.text;
    } catch (error) {
        console.error('Error transcribing audio:', error.message);
        throw error;
    }
}

// Function to check if the WhatsApp message is valid
function isValidWhatsappMessage(body) {
    console.log("Message type", body.entry[0].changes[0].value.messages[0]?.type);

    return (
        body.object &&
        body.entry &&
        body.entry[0]?.changes &&
        body.entry[0].changes[0]?.value &&
        body.entry[0].changes[0].value.messages &&
        body.entry[0].changes[0].value.messages[0] &&
        (body.entry[0].changes[0].value.messages[0]?.type === 'text' ||
         body.entry[0].changes[0].value.messages[0]?.type === 'audio'||
         body.entry[0].changes[0].value.messages[0]?.type === 'button'
        )
    );
}

module.exports = { processWhatsappMessage, isValidWhatsappMessage };
