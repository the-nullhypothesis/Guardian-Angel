const { getScheduledJobsCollection, getPersonalDataCollection, getResponseTrackingCollection } = require('./db');
const axios = require('axios');
const { DateTime } = require("luxon");

// Configure the cron-job API endpoints
const CRONJOB_API_URL = 'https://api.cron-job.org';
const CRONJOB_API_KEY = process.env.CRON_JOB_API_KEY;

/**
 * Schedules a daily job to collect personal information from the user
 * @param {string} phoneNumber - The user's WhatsApp phone number
 * @returns {Promise<object>} - The created job details
 */
async function schedulePersonalInfoCollection(phoneNumber) {
    try {
        console.log(`Scheduling personal info collection for ${phoneNumber}`);
        
        // Generate a unique job ID for this personal info collection schedule
        const jobId = `personal_info_${phoneNumber}_${Date.now()}`;
        
        // Create the job URL that will be called by the cron service
        const jobUrl = `${process.env.BASE_URL}/api/personal-info-collection/${jobId}`;
        
        // Schedule the job to run at 2:30 PM (14:30) daily
        const hour = 14;
        const minute = 30;
        
        // Create the cron job through the cron-job.org API
        const cronJobResponse = await createCronJob(
            `Personal Info Collection for ${phoneNumber}`,
            jobUrl,
            { hour, minute }
        );
        
        if (cronJobResponse.status !== 200) {
            throw new Error('Failed to create cron job for personal information collection');
        }
        
        // Store the job details in our database
        const scheduledJobsCollection = await getScheduledJobsCollection();
        const jobData = {
            jobId,
            cronJobId: cronJobResponse.data.jobId,
            phoneNumber,
            type: 'personal_info_collection',
            schedule: { hour, minute },
            status: 'active',
            createdAt: new Date(),
            lastRun: null,
            nextRun: calculateNextRunTime(hour, minute),
            metadata: {
                createdBy: 'personalInfoManager',
                baseUrl: process.env.BASE_URL,
            }
        };
        
        await scheduledJobsCollection.insertOne(jobData);
        console.log(`Successfully scheduled personal info collection for ${phoneNumber}`);
        
        return jobData;
    } catch (error) {
        console.error('Error scheduling personal info collection:', error);
        throw error;
    }
}

/**
 * Schedules an hourly summary for a user
 * @param {string} phoneNumber - The user's WhatsApp phone number
 * @returns {Promise<object>} - The created job details
 */
async function scheduleHourlySummary(phoneNumber) {
    try {
        console.log(`Scheduling hourly summary for ${phoneNumber}`);
        
        // Format phone number for consistency
        const formattedPhoneNumber = phoneNumber.startsWith("+") ? phoneNumber : `+${phoneNumber}`;
        
        // Generate a unique job ID for this hourly summary schedule
        const jobId = `hourly_summary_${formattedPhoneNumber}_${Date.now()}`;
        
        // Create the job URL that will be called by the cron service
        const jobUrl = `${process.env.BASE_URL}/api/scheduled-jobs/${jobId}`;
        
        // Create a message for the hourly summary
        const message = "Give me a summary of my current health status based on the most recent data";
        
        // Schedule the job to run every hour
        const hour = -1; // -1 means every hour
        const minute = 0; // At the top of each hour
        
        // Create the cron job through the cron-job.org API
        const cronJobResponse = await createCronJob(
            `Hourly Health Summary for ${formattedPhoneNumber}`,
            jobUrl,
            { hour, minute }
        );
        
        if (cronJobResponse.status !== 200) {
            throw new Error('Failed to create cron job for hourly summary');
        }
        
        // Store the job details in our database
        const scheduledJobsCollection = await getScheduledJobsCollection();
        const jobData = {
            jobId,
            cronJobId: cronJobResponse.data.jobId,
            phoneNumber: formattedPhoneNumber,
            message,
            schedule: { hour, minute },
            status: 'active',
            createdAt: new Date(),
            lastRun: null,
            nextRun: new Date().setMinutes(0, 0, 0), // Next hour start
            metadata: {
                createdBy: 'hourly_summary_scheduler',
                baseUrl: process.env.BASE_URL,
            }
        };
        
        await scheduledJobsCollection.insertOne(jobData);
        console.log(`Successfully scheduled hourly summary for ${formattedPhoneNumber}`);
        
        return jobData;
    } catch (error) {
        console.error('Error scheduling hourly summary:', error);
        throw error;
    }
}

/**
 * Creates a new cron job via the cron-job.org API
 */
async function createCronJob(jobTitle, url, schedule) {
    try {
        const scheduleConfig = {
            timezone: "Asia/Karachi",
            hours: [schedule.hour],
            minutes: [schedule.minute],
            mdays: [-1], // Every day
            months: [-1], // Every month
            wdays: [-1], // Every day of the week
        };

        const response = await axios.put(
            `${CRONJOB_API_URL}/jobs`,
            {
                job: {
                    title: jobTitle,
                    url: url,
                    requestMethod: 1, // POST method
                    enabled: true,
                    saveResponses: false,
                    schedule: scheduleConfig,
                },
            },
            {
                headers: {
                    Authorization: `Bearer ${CRONJOB_API_KEY}`,
                    "Content-Type": "application/json",
                },
            }
        );
        return response;
    } catch (error) {
        console.error(`Failed to create cron job: ${error.message}`);
        throw new Error(`Failed to create cron job: ${error.message}`);
    }
}

/**
 * Track response in the response tracking collection
 * @param {string} sessionId - The user's WhatsApp phone number
 * @param {string} messageType - Type of message being tracked
 * @param {string} message - The message content
 */
async function trackMessageInResponseCollection(sessionId, messageType, message) {
    try {
        // Format phone number for consistency
        const formattedPhoneNumber = sessionId.startsWith("+") ? sessionId : `+${sessionId}`;
        const timestamp = DateTime.now().setZone("Asia/Karachi").toFormat("yyyy-MM-dd HH:mm:ss");
        
        // Prepare tracking data
        const responseData = {
            PERSONAL: "none",
            IMAGE: "none",
            URGENCY: "not urgent",
            RESPONSES: [message],
            QUESTIONS: "none",
        };
        
        const trackingData = {
            sessionId: formattedPhoneNumber,
            timestamp,
            userQuery: "system_generated",
            responseData,
            metadata: {
                isFromReminder: false,
                isFollowUp: false,
                isNudge: false,
                model: "none",
                promptType: messageType,
                status: "success",
                executionTime: 0
            }
        };
        
        // Get the response tracking collection
        const responseTrackingCollection = await getResponseTrackingCollection();
        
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
                            $position: 0 // Insert at the beginning of the array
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
        
        console.log(`Tracked ${messageType} message for ${formattedPhoneNumber}`);
    } catch (error) {
        console.error(`Error tracking message: ${error.message}`);
        // Non-blocking error - we don't want to fail the main function if tracking fails
    }
}

/**
 * Calculate the next run time for a scheduled job based on hour and minute
 */
function calculateNextRunTime(hour, minute) {
    const now = DateTime.now().setZone("Asia/Karachi");
    let nextRun = now.set({ hour, minute, second: 0, millisecond: 0 });
    
    // If the time has already passed today, schedule for tomorrow
    if (nextRun < now) {
        nextRun = nextRun.plus({ days: 1 });
    }
    
    return nextRun.toJSDate();
}

/**
 * Process a personal information collection request
 * This will be called by the cron job
 */
async function processPersonalInfoCollection(jobId, phoneNumber) {
    try {
        // Define the list of required personal information fields
        const requiredFields = {
            'name': 'name',
            'age': 'age',
            'height': 'height',
            'weight': 'weight',
            'gender': 'gender',
            'conditions': 'pre-existing conditions or diseases',
            // 'medication': `medication you're currently taking`,
            // 'activityLevel': 'activity level', 
            // 'fitnessGoal': 'fitness goal',
            // 'units': 'preferred units (metric/imperial)'
        };
        
        // Get current personal information from the database
        const personalCollection = getPersonalDataCollection();
        const existingInfo = await personalCollection.find({ 
            sessionId: phoneNumber.startsWith("+") ? phoneNumber : `+${phoneNumber}`
        }).toArray();
        
        // Create a set of fields that are already provided
        const providedFields = new Set();
        if (existingInfo.length > 0) {
            for (const document of existingInfo) {
                for (const key in document) {
                    if (key !== '_id' && key !== 'sessionId' && requiredFields[key]) {
                        providedFields.add(key);
                    }
                }
            }
        }
        
        // Find missing fields
        const missingFields = [];
        for (const [key, label] of Object.entries(requiredFields)) {
            if (!providedFields.has(key)) {
                missingFields.push(label);
            }
        }
        
        // If more than 3 fields are missing, just pick 4 randomly to ask about
        let fieldsToAsk = missingFields;
        if (missingFields.length > 3) {
            fieldsToAsk = [];
            const indices = new Set();
            while (indices.size < 4) {
                indices.add(Math.floor(Math.random() * missingFields.length));
            }
            fieldsToAsk = Array.from(indices).map(i => missingFields[i]);
        }
        
        // If there are missing fields, create a message to ask for them
        if (fieldsToAsk.length > 0) {
            // Different message templates for requesting personal information
            const messageTemplates = [
                `I've noticed I don't have information about your ${fieldsToAsk.join(', ')}. Providing this can help me give you more personalized health insights.\r\rSimply reply with the information in a simple format like "My age is 35" or "I am 175cm tall".`,
                `To provide more tailored health recommendations, I'd like to know your ${fieldsToAsk.join(', ')}.\r\rYou can share this information in any format that's convenient for you.`,
                `For better health analysis, could you please share your ${fieldsToAsk.join(', ')}?\r\rThis helps me contextualize your health data more effectively.`,
                `Would you mind sharing your ${fieldsToAsk.join(', ')}? This information would help me provide more relevant health insights based on your specific circumstances.\r\rJust reply with the details in whatever way is easiest for you.`,
                `I can make my health insights more relevant to you if I know your ${fieldsToAsk.join(', ')}.\r\rCare to share this information with me?`
            ];
            
            // Select a random message template
            const message = messageTemplates[Math.floor(Math.random() * messageTemplates.length)];
            
            // Track this personal info message
            await trackMessageInResponseCollection(phoneNumber, "personal_info_request", message);
            
            return {
                jobId,
                phoneNumber,
                message,
                success: true
            };
        }
        
        // If all fields are provided, don't send any message
        return {
            jobId,
            phoneNumber,
            message: "<DO NOT SEND>", // This special message will be caught by the message handler
            success: true
        };
    } catch (error) {
        console.error('Error processing personal info collection:', error);
        throw error;
    }
}

module.exports = { 
    schedulePersonalInfoCollection,
    processPersonalInfoCollection,
    scheduleHourlySummary,
    trackMessageInResponseCollection
};
