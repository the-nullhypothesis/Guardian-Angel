const express = require('express');
const { getScheduledJobsCollection, getPersonalDataCollection, getLongHistoryCollection, getHistoryCollection } = require('./db');
const { sendImage, sendMessage, sendTemplate } = require('./messageHandler');
const { processWhatsappMessage, isValidWhatsappMessage } = require('./webhookHandler');
const { generateResponse } = require('./prompt_generator');
const { generateResponsefromData } = require('./prompt_generator_app');
const { processPersonalInfoCollection, scheduleHourlySummary } = require('./personalInfoManager');
require('dotenv').config();

const app = express();
// app.use(express.json());
app.use(express.json({ limit: '50mb' }));  // Allow 50MB request body

const PORT = process.env.PORT || 3000;

// Basic endpoint to test server
app.get("/", async (req, res) => {

    res.status(200).json({ message: "Go away" });
});

// API endpoint to send a custom message
app.post('/sendMessage', async (req, res) => {
    try {
        const { recipient, message } = req.body; // Access parsed JSON directly
        if (!recipient || !message) {
            return res.status(400).json({ error: 'Recipient and message are required.' });
        }

        const data = {
            "messaging_product": "whatsapp",
            "preview_url": false,
            "recipient_type": "individual",
            "to": recipient,
            "type": "text",
            "text": {
                "body": message
            }
        };

        const response = await sendMessage(data);
        res.status(200).json({ success: true, response });
    } catch (error) {
        console.error('Error sending WhatsApp message:', error.message);
        return res.status(500).json({ error: `Failed to send message: ${error.message}` });
    }
});


// server.js - Add this route to your Express app
app.post('/api/scheduled-jobs/:jobId', async (req, res) => {
    try {
        const { jobId } = req.params;
        
        // Get job details from MongoDB
        const scheduledJobsCollection = await getScheduledJobsCollection();
        const jobDetails = await scheduledJobsCollection.findOne({ jobId });
        
        if (!jobDetails) {
            console.error(`Job ${jobId} not found`);
            return res.status(404).json({ error: 'Job not found' });
        }
        
        // Generate response using your existing generateResponse function
        const generatedResponse = await generateResponse(jobDetails.message, jobDetails.phoneNumber, true);
        const waId = jobDetails.phoneNumber;

        res.status(200).json({
            success: true,
            jobId,
        });

        // console.log(generatedResponse)

        if (generatedResponse.IMAGE !== "none") {
            // Send first message with image
            const msgres = await sendImage(waId, generatedResponse.RESPONSES[0], generatedResponse.IMAGE);
            console.log(msgres);
            
            // Send any remaining messages in the RESPONSES array
            for (let i = 1; i < generatedResponse.RESPONSES.length; i++) {
                await new Promise(resolve => setTimeout(resolve, 500)); // 500ms delay
                await sendTemplate("llm_message_2", waId, generatedResponse.RESPONSES[i]);
            }
            
            // Send follow-up questions if available
            if (generatedResponse.QUESTIONS !== "none") {
                await new Promise(resolve => setTimeout(resolve, 2000)); // 2 second delay
                const questions = "Here are two follow-up questions you can ask:\r" + generatedResponse.QUESTIONS;
                await sendTemplate("llm_message", waId, questions);
            }
        }
        else {
            // Send each message in the RESPONSES array
            for (let i = 0; i < generatedResponse.RESPONSES.length; i++) {
                await sendTemplate("llm_message_2", waId, generatedResponse.RESPONSES[i]);
                await new Promise(resolve => setTimeout(resolve, 500)); // 500ms delay
            }
            
            // Send follow-up questions if available
            if (generatedResponse.QUESTIONS !== "none") {
                await new Promise(resolve => setTimeout(resolve, 2000)); // 2 second delay
                const questions = "Here are two follow-up questions you can ask:\r" + generatedResponse.QUESTIONS;
                await sendTemplate("llm_message", waId, questions);
            }
        }
        
        // Update job details with last run information
        await scheduledJobsCollection.updateOne(
            { jobId },
            {
                $set: {
                    lastRun: new Date(),
                    lastRunStatus: 'success',
                    nextRun: new Date(Date.now() + 24 * 60 * 60 * 1000), // Next day
                    lastResponse: generatedResponse.RESPONSES.join("\r")
                },
                $inc: { runCount: 1 }
            }
        );
        
        // Also log to history collection for tracking
        // const historyCollection = await getHistoryCollection();
        // await historyCollection.insertOne({
        //     type: 'scheduled_job_execution',
        //     jobId,
        //     executedAt: new Date(),
        //     status: 'success',
        //     response: generatedResponse.RESPONSE,
        // });
        
        
    } catch (error) {
        console.error(`Error executing scheduled job: ${error.message}`);
        
        // Log error to database
        const scheduledJobsCollection = await getScheduledJobsCollection();
        await scheduledJobsCollection.updateOne(
            { jobId: req.params.jobId },
            {
                $set: {
                    lastRunStatus: 'error',
                    lastError: error.message,
                    lastErrorAt: new Date()
                }
            }
        );
        
        // res.status(500).json({
        //     success: false,
        //     error: error.message
        // });
    }
});

// API endpoint to handle personal information collection jobs
app.post('/api/personal-info-collection/:jobId', async (req, res) => {
    try {
        const { jobId } = req.params;
        
        // Get job details from MongoDB
        const scheduledJobsCollection = await getScheduledJobsCollection();
        const jobDetails = await scheduledJobsCollection.findOne({ 
            jobId, 
            type: 'personal_info_collection' 
        });
        
        if (!jobDetails) {
            console.error(`Personal info collection job ${jobId} not found`);
            return res.status(404).json({ error: 'Job not found' });
        }
        
        // Process the personal info collection request
        const result = await processPersonalInfoCollection(jobId, jobDetails.phoneNumber);
        
        // Send an immediate response to the cron job service
        res.status(200).json({
            success: true,
            jobId,
            message: 'Personal info collection job processed'
        });
        
        // Send the personalized question to the user
        await sendTemplate("llm_message_2", jobDetails.phoneNumber, result.message);
        
        // Update job details with last run information
        await scheduledJobsCollection.updateOne(
            { jobId },
            {
                $set: {
                    lastRun: new Date(),
                    lastRunStatus: 'success',
                    nextRun: new Date(Date.now() + 24 * 60 * 60 * 1000), // Schedule for next day
                    lastMessage: result.message
                },
                $inc: { runCount: 1 }
            }
        );
        
    } catch (error) {
        console.error(`Error executing personal info collection job: ${error.message}`);
        
        // Log error to database if possible
        try {
            const scheduledJobsCollection = await getScheduledJobsCollection();
            await scheduledJobsCollection.updateOne(
                { jobId: req.params.jobId },
                {
                    $set: {
                        lastRunStatus: 'error',
                        lastError: error.message,
                        lastErrorAt: new Date()
                    }
                }
            );
        } catch (dbError) {
            console.error(`Failed to log error to database: ${dbError.message}`);
        }
        
        // res.status(500).json({
        //     success: false,
        //     error: error.message
        // });
    }
});

// Additional utility endpoints you might want to add:

// Get all scheduled jobs
app.get('/api/scheduled-jobs', async (req, res) => {
    try {
        const scheduledJobsCollection = await getScheduledJobsCollection();
        const jobs = await scheduledJobsCollection.find({ status: 'active' }).toArray();
        res.json(jobs);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Delete a scheduled job
app.delete('/api/scheduled-jobs/:jobId', async (req, res) => {
    try {
        const { jobId } = req.params;
        const scheduledJobsCollection = await getScheduledJobsCollection();
        
        // First get the job to get the cronJobId
        const job = await scheduledJobsCollection.findOne({ jobId });
        if (!job) {
            return res.status(404).json({ error: 'Job not found' });
        }
        
        // Delete from cron-job.org
        await axios.delete(`${CRONJOB_API_URL}/jobs/${job.cronJobId}`, {
            headers: { 'Authorization': `Bearer ${CRONJOB_API_KEY}` }
        });
        
        // Mark as inactive in our database (soft delete)
        await scheduledJobsCollection.updateOne(
            { jobId },
            { $set: { status: 'inactive', deletedAt: new Date() } }
        );
        
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Modify to make app endpoint for testing generateResponse
app.post('/test-endpoint', async (req, res) => {
    try {
        const { recipient, message } = req.body; // Access parsed JSON directly

        // Validate input data
        if (!recipient || !message) {
            return res.status(400).json({ error: 'Recipient and message are required.' });
        }

        const fullResponse = await generateResponsefromData(message, recipient);
        console.log("Returning from function");
        
        // Send each response in the array
        for (let i = 0; i < fullResponse.RESPONSES.length; i++) {
            await sendTemplate("llm_message", recipient, fullResponse.RESPONSES[i]);
        }
        
        // Return the generated response and urgency flag as a JSON object
        res.status(200).json({
            success: true,
            urgencyFlag: fullResponse.URGENCY,
            response: fullResponse.RESPONSES,
        });
    } catch (error) {
        console.error('Error in test-endpoint:', error.message);
        return res.status(500).json({ error: `Failed to process the request: ${error.message}` });
    }
});

// Modify to make app endpoint for testing generateResponse
app.post('/test-msg-endpoint', async (req, res) => {
    try {
        const { recipient, message } = req.body; // Access parsed JSON directly
        console.log(req.body)
        // Validate input data
        if (!recipient || !message) {
            return res.status(400).json({ error: 'Recipient and message are required.' });
        }

        const fullResponse = await generateResponse(message, recipient);
        console.log(fullResponse.RESPONSES)
        
        // if (fullResponse.IMAGE !== "none") {
        //     console.log(fullResponse.IMAGE)
        //     // Send first message with image
        //     const msgres = await sendImage(recipient, fullResponse.RESPONSES[0], fullResponse.IMAGE);
        //     console.log(msgres);
            
        //     // Send any remaining messages in the RESPONSES array
        //     for (let i = 1; i < fullResponse.RESPONSES.length; i++) {
        //         await sendTemplate("llm_message_2", recipient, fullResponse.RESPONSES[i]);
        //     }
        // }
        // else {
        //     // Send each message in the RESPONSES array
        //     for (let i = 0; i < fullResponse.RESPONSES.length; i++) {
        //         await sendTemplate("llm_message_2", recipient, fullResponse.RESPONSES[i]);
        //     }
            
        //     // Send follow-up questions if available
        //     if (fullResponse.QUESTIONS !== "none") {
        //         const questions = "Here are two follow-up questions you can ask:\r" + fullResponse.QUESTIONS;
        //         await sendTemplate("llm_message", recipient, questions);
        //     }
        // }

        // Return the generated response and urgency flag as a JSON object
        res.status(200).json({
            success: true,
            urgencyFlag: fullResponse.URGENCY,
            response: fullResponse,
        });
    } catch (error) {
        console.error('Error in test-msg-endpoint:', error.message);
        return res.status(500).json({ error: `Failed to process the request: ${error.message}` });
    }
});
// data from app comes here

app.post('/v1/sensors', async (req, res) => {
    try {
        const { recipient, message } = req.body; // Access parsed JSON directly

        // Validate input data
        if (!recipient || !message) {
            return res.status(400).json({ error: 'Recipient and message are required.' });
        }

        const fullResponse = await generateResponsefromData(message, recipient);
        
        let response = null;

        if (fullResponse.URGENCY == "urgent") {
            // console.log("aaaaa1", fullResponse.RESPONSES)
            // Send each message in the RESPONSES array for urgent messages
            for (let i = 0; i < fullResponse.RESPONSES.length; i++) {
                // if (fullResponse.RESPONSES[i] == undefined)
                // {
                //     console.log(fullResponse.RESPONSES.length, i)
                //     break;
                // }
                response = await sendTemplate("llm_message_2", recipient, fullResponse.RESPONSES[i]);
            }
        }

        console.log(recipient, fullResponse);

        res.status(200).json({ success: true, response });
        // await sendMessage(data);
    } catch (error) {
        console.error('Error in app-endpoint:', error.message);
        return res.status(500).json({ error: `Failed to process the request: ${error.message}` });
    }
});

// API endpoint to send a template message
app.post('/sendTemplate', async (req, res) => {
    console.log(req.body)
    try {
        const { recipient, template, message = null } = req.body;
        if (!recipient || !template) {
            return res.status(400).json({ error: 'Recipient and template are required.' });
        }
        const response = await sendTemplate(template, recipient, message);

        // Run personal information workflow if the template is api_test
        if (template === 'api_test') {
            try {
                // Generate a temporary job ID for this one-time collection
                const tempJobId = `temp_personal_info_${Date.now()}`;
                
                // Process personal information collection immediately
                const personalInfoResult = await processPersonalInfoCollection(tempJobId, recipient);
                
                // If there's a message to send (not the special DO NOT SEND marker)
                if (personalInfoResult.message !== "<DO NOT SEND>") {
                    await sendTemplate("llm_message_2", recipient, personalInfoResult.message);
                }
                
                console.log(`Personal information collection triggered for ${recipient}`);
            } catch (infoError) {
                console.error(`Failed to run personal information collection: ${infoError.message}`);
                // Continue execution despite error in personal info collection
            }
        }

        res.status(200).json({ success: true, response });
    } catch (error) {
        console.error('Error sending WhatsApp message:', error.message);
        return res.status(500).json({ error: `Failed to send message: ${error.message}` });
    }
});

app.get('/preventInactivity', async (req, res) => {
    console.log("inactivity timer")
    res.status(200).json({ success: true, response: "prevented inactivity" });
});

// Webhook verification (GET)
app.get('/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode && token) {
        if (mode === 'subscribe' && token === process.env.VERIFY_TOKEN) {
            console.log('WEBHOOK_VERIFIED');
            res.status(200).send(challenge);
        } else {
            res.status(403).send({ status: 'error', message: 'Verification failed' });
        }
    } else {
        res.status(400).send({ status: 'error', message: 'Missing parameters' });
    }
});

// Webhook event handler (POST)
app.post('/webhook', async (req, res) => {
    const body = req.body;

    // Send a quick response to avoid duplicates
    res.status(200).send({ status: 'ok' });

    // Check for WhatsApp status updates (delivery, read, etc.)
    if (body.entry?.[0]?.changes?.[0]?.value?.statuses) {
        const statuses = body.entry[0].changes[0].value.statuses;
        // console.log('Received a WhatsApp status update.', JSON.stringify(statuses, null, 2));
        return;
    }

    try {
        // console.log("isValid", isValidWhatsappMessage(body))
        // Process valid WhatsApp messages
        if (isValidWhatsappMessage(body)) {
            await processWhatsappMessage(body);
        } else {
            console.error('Not a WhatsApp API event');
        }
    } catch (err) {
        console.error('Error processing webhook event:', err.message);
    }
});

// Start the server
app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});

// API endpoint to schedule a summary for the recipient
app.post('/scheduleSummary', async (req, res) => {
    try {
        const { recipient } = req.body;
        if (!recipient) {
            return res.status(400).json({ error: 'Recipient is required.' });
        }

        // Use the new scheduleHourlySummary function instead of generateResponse
        const jobData = await scheduleHourlySummary(recipient);

        res.status(200).json({
            success: true,
            message: "Hourly summary successfully scheduled",
            jobDetails: {
                jobId: jobData.jobId,
                phoneNumber: jobData.phoneNumber,
                nextRun: new Date(jobData.nextRun).toISOString(),
                schedule: "hourly"
            }
        });

    } catch (error) {
        console.error('Error scheduling summary:', error.message);
        return res.status(500).json({ error: `Failed to schedule summary: ${error.message}` });
    }
});

// API endpoint to test personal information flow
app.get('/test-personal-info/:phoneNumber', async (req, res) => {
    try {
        const { phoneNumber } = req.params;
        const { triggerCollection } = req.query; // Optional query param to trigger collection
        
        // Format phone number correctly
        const formattedPhoneNumber = phoneNumber.startsWith("+") ? phoneNumber : `+${phoneNumber}`;
        
        // Define the list of required personal information fields
        const requiredFields = {
            'name': 'name',
            'age': 'age',
            'height': 'height',
            'weight': 'weight',
            'gender': 'gender',
            // 'activityLevel': 'activity level', 
            // 'fitnessGoal': 'fitness goal',
            // 'units': 'preferred units (metric/imperial)'
        };
        
        // Get current personal information from the database
        const personalCollection = await getPersonalDataCollection();
        const existingInfo = await personalCollection.find({ 
            sessionId: formattedPhoneNumber
        }).toArray();
        
        // Create a set of fields that are already provided
        const providedFields = {};
        const missingFields = [];
        
        // Check what fields are already provided and what are missing
        for (const [key, label] of Object.entries(requiredFields)) {
            let found = false;
            
            if (existingInfo.length > 0) {
                for (const document of existingInfo) {
                    if (document[key] !== undefined) {
                        providedFields[key] = document[key];
                        found = true;
                        break;
                    }
                }
            }
            
            if (!found) {
                missingFields.push(label);
            }
        }
        
        // If requested, trigger the personal information collection process
        let collectionResponse = null;
        if (triggerCollection === 'true' && missingFields.length > 0) {
            // Generate a temporary job ID for this test collection
            const tempJobId = `test_personal_info_${Date.now()}`;
            
            // Process personal information collection
            const personalInfoResult = await processPersonalInfoCollection(tempJobId, formattedPhoneNumber);
            
            // If there's a message to send (not the special DO NOT SEND marker)
            if (personalInfoResult.message !== "<DO NOT SEND>") {
                // Send the message to the user
                await sendTemplate("llm_message_2", formattedPhoneNumber, personalInfoResult.message);
                collectionResponse = personalInfoResult.message;
            } else {
                collectionResponse = "All required information is already provided.";
            }
        }
        
        // Return a comprehensive response
        res.status(200).json({
            phoneNumber: formattedPhoneNumber,
            providedInformation: providedFields,
            missingInformation: missingFields,
            collectionTriggered: triggerCollection === 'true',
            collectionResponse: collectionResponse,
            requiredFields: requiredFields
        });
        
    } catch (error) {
        console.error('Error testing personal information flow:', error.message);
        res.status(500).json({ error: `Failed to test personal information flow: ${error.message}` });
    }
});