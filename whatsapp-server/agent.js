const { DynamicTool } = require('langchain/tools');
const vega = require('vega');
const vegaLite = require('vega-lite');
const sharp = require('sharp');
const path = require('path');
const { getScheduledJobsCollection } = require('./db');
const axios = require('axios');

const CRONJOB_API_URL = 'https://api.cron-job.org';
const CRONJOB_API_KEY = process.env.CRON_JOB_API_KEY;


async function createCronJob(jobTitle, url, schedule) {
  try {
    const scheduleConfig = schedule.oneTime
      ? { timezone: "Asia/Karachi", runAt: schedule.date } // One-time job
      : {
          timezone: "Asia/Karachi",
          hours: schedule.hour === -1 ? [-1] : [schedule.hour], // -1 for every hour
          minutes: [schedule.minute],
          mdays: schedule.date ? [] : [-1],
          months: [-1],
          wdays: [-1],
        };

    const response = await axios.put(
      `${CRONJOB_API_URL}/jobs`,
      {
        job: {
          title: jobTitle,
          url: url,
          requestMethod: 1,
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

// Helper function to update an existing cron job
async function updateCronJob(jobId, updates) {
  console.log(jobId)
  try {
      const response = await axios.patch(
          `${CRONJOB_API_URL}/jobs/${jobId}`,
          {
              job: updates
          },
          {
              headers: {
                  'Authorization': `Bearer ${CRONJOB_API_KEY}`,
                  'Content-Type': 'application/json'
              }
          }
      );
      return response.data;
  } catch (error) {
      console.error(`Failed to update cron job: ${error.message}`);
      throw new Error(`Failed to update cron job: ${error.message}`);
  }
}

// Helper function to delete an existing cron job
async function deleteCronJob(jobId) {
  try {
      const response = await axios.delete(
          `${CRONJOB_API_URL}/jobs/${jobId}`,
          {
              headers: {
                  'Authorization': `Bearer ${CRONJOB_API_KEY}`,
                  'Content-Type': 'application/json'
              }
          }
      );
      return response.data;
  } catch (error) {
      console.error(`Failed to delete cron job: ${error.message}`);
      throw new Error(`Failed to delete cron job: ${error.message}`);
  }
}

// Create a custom tool for addition
const addTwoNumbersTool = new DynamicTool({
  name: "addTwoNumbers",
  description: "Adds two numbers in a comma separated string and returns the result.",
  func: async (input) => {
    try {
        console.log("add 2 numbers called")
      // Input validation
      if (!input || typeof input !== 'string') {
        throw new Error("Input must be a string of two numbers separated by a comma");
      }

      // Parse and validate numbers
      const numbers = input.split(",").map(num => parseFloat(num.trim()));
      
      if (numbers.length !== 2) {
        throw new Error("Exactly two numbers must be provided");
      }
      
      if (numbers.some(isNaN)) {
        throw new Error("Both inputs must be valid numbers");
      }

      // Perform addition
      const result = numbers[0] + numbers[1];
      
      return `The sum of ${numbers[0]} and ${numbers[1]} is ${result}`;
    } catch (error) {
      return `Error: ${error.message}`;
    }
  },
});

// - timeLabels: A list of x-axis labels, formatted as "Weekday Time" (e.g., "Wed 01:15 AM").
const generateLinePlotTool = new DynamicTool({
  name: "generateLinePlot",
  description:`
  "Generates a line plot from the provided data. The input format is: [values];Title;[highlightIndices];[timeLabels].
    - values: A list of at least 5 numerical data points. If there are less than 5, you may *reasonably extrapolate*.
    - Title: A string representing the plot title.
    - highlightIndices: A list of indices indicating important points to highlight.
    - timeLabels: A list of x-axis labels, formatted as "Time" (e.g., "01:15 AM").
  `,
  func: async (input) => {
    try {
      console.log("generateLinePlot called");

      // Parse input components
      const parts = input.split(";");
      if (parts.length < 4) {
        return "Error: Input must have four parts separated by semicolons: data array, title, highlight indices, and time labels.";
      }

      // Parse data values
      let values;
      try {
        values = JSON.parse(parts[0].trim());
        if (!Array.isArray(values) || values.length < 10) {
          return "Error: First parameter must be a JSON array with at least 10 data points.";
        }
      } catch (e) {
        return "Error: Could not parse data array. Ensure it's a valid JSON array.";
      }

      // Get title
      const title = parts[1].trim();
      
      // Parse highlight indices
      let highlightIndices = [];
      try {
        if (parts[2].trim()) {
          highlightIndices = JSON.parse(parts[2].trim());
          if (!Array.isArray(highlightIndices)) {
            return "Error: Highlight indices must be a JSON array of numbers.";
          }
        }
      } catch (e) {
        return "Error: Could not parse highlight indices. Ensure it's a valid JSON array.";
      }

      // Parse time labels
      let timeLabels;
      try {
        timeLabels = JSON.parse(parts[3].trim());
        if (!Array.isArray(timeLabels) || timeLabels.length !== values.length) {
          return "Error: Time labels must be a JSON array with the same length as data values.";
        }
      } catch (e) {
        return "Error: Could not parse time labels. Ensure it's a valid JSON array.";
      }

      // Create data objects with highlight flags
      const highlightSet = new Set(highlightIndices);
      const data = values.map((value, index) => ({
        index,
        value,
        highlight: highlightSet.has(index),
        xTick: timeLabels[index]
      }));

      // Create Vega-Lite spec
      const spec = {
        $schema: "https://vega.github.io/schema/vega-lite/v5.json",
        width: 600,
        height: 400,
        title: { text: title, fontSize: 20, anchor: "middle", offset: 15 },
        data: { values: data },
        layer: [
          // Line layer
          {
            mark: { type: "line", strokeWidth: 2, color: "steelblue" },
            encoding: {
              x: {
                field: "xTick",
                type: "ordinal",
                axis: {
                  title: "Time",
                  labelAngle: -45,
                  grid: false
                }
              },
              y: {
                field: "value",
                type: "quantitative",
                title: "Value",
                scale: { domain: [Math.min(...values), Math.max(...values)] },
                axis: { grid: false }
              }
            }
          },
          // Regular points
          {
            mark: { type: "point", size: 50, color: "gray" },
            transform: [{ filter: "datum.highlight != true" }],
            encoding: {
              x: { field: "xTick", type: "ordinal" },
              y: { field: "value", type: "quantitative" }
            }
          },
          // Highlighted points
          {
            mark: { type: "point", size: 150, color: "red" },
            transform: [{ filter: "datum.highlight == true" }],
            encoding: {
              x: { field: "xTick", type: "ordinal" },
              y: { field: "value", type: "quantitative" }
            }
          }
        ],
        config: { background: "white" }
      };

      // Render and save the image
      const vegaSpec = vegaLite.compile(spec).spec;
      const view = new vega.View(vega.parse(vegaSpec), { renderer: "none" });
      const svg = await view.toSVG();
      
      const outputPath = path.join(__dirname, "line_plot.png");
      await sharp(Buffer.from(svg)).png().toFile(outputPath);
      
      return outputPath;
    } catch (error) {
      console.error(`Error generating plot: ${error.message}`);
      return `Error: Failed to generate plot. ${error.message}`;
    }
  }
});

const scheduleStatusUpdateTool = new DynamicTool({
  name: "scheduleStatusUpdate",
  description: `Schedules a status update message. Supports two formats:
    - Daily updates at specific time: 'HH:mm;Message;PhoneNumber' (e.g. '14:30;Daily report;1234567890')
    - Hourly updates: 'hourly;Message;PhoneNumber'
    Message should be in the form of an instruction.
    Returns job ID on success or error message on failure.`,
  func: async (input) => {
    try {
      console.log("scheduleStatusUpdate called", input);

      if (!input || typeof input !== "string") {
        throw new Error(
          "Input must be a string in the format 'HH:mm;Message;PhoneNumber' (daily) or 'hourly;Message;PhoneNumber'."
        );
      }

      const parts = input.split(";");
      if (parts.length !== 3) {
        throw new Error(
          "Input must include exactly three parts: time format, message, and phone number separated by semicolons."
        );
      }

      const [timeInput, message, phoneNumber] = parts.map(item => item.trim());

      if (!timeInput || !message || !phoneNumber) {
        throw new Error(
          "Input must include non-empty time (either 'HH:mm' or 'hourly'), message, and phone number."
        );
      }

      let jobSchedule;
      
      if (timeInput.toLowerCase() === "hourly") {
        // Schedule an hourly job
        jobSchedule = {
          hour: -1, // Every hour
          minute: 0, // At the 0th minute of the hour
          description: "Hourly status update",
        };
      } else if (/^\d{2}:\d{2}$/.test(timeInput)) {
        // Daily job (e.g., 14:30)
        const [hour, minute] = timeInput.split(":").map(Number);
        
        if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
          throw new Error("Time must be in HH:mm 24-hour format.");
        }
        
        jobSchedule = {
          hour,
          minute,
          description: `Daily status update at ${timeInput}`,
        };
      } else {
        throw new Error("Invalid time format. Use 'HH:mm' for daily updates or 'hourly' for hourly updates.");
      }

      // Generate a unique job ID
      const jobId = `status_update_${Date.now()}`;
      const jobUrl = `${process.env.BASE_URL}/api/scheduled-jobs/${jobId}`;

      // Create the cron job on cron-job.org
      const cronJobResponse = await createCronJob(
        `Status Update ${phoneNumber} - ${message.substring(0, 30)}...`,
        jobUrl,
        {
          hour: jobSchedule.hour,
          minute: jobSchedule.minute,
          date: undefined, // No one-time schedules
        }
      );

      if (cronJobResponse.status !== 200) {
        return `Failed to create scheduled job. API returned status ${cronJobResponse.status}.`;
      }

      // Store job details in MongoDB
      const scheduledJobsCollection = await getScheduledJobsCollection();
      await scheduledJobsCollection.insertOne({
        jobId,
        cronJobId: cronJobResponse.data.jobId,
        message,
        phoneNumber,
        schedule: { hour: jobSchedule.hour, minute: jobSchedule.minute },
        status: "active",
        createdAt: new Date(),
        lastRun: null,
        nextRun: jobSchedule.hour === -1
          ? new Date().setMinutes(0, 0, 0) // Next hour
          : new Date().setHours(jobSchedule.hour, jobSchedule.minute, 0, 0), // Next specific time
        metadata: {
          createdBy: "scheduleStatusUpdateTool",
          baseUrl: process.env.BASE_URL,
        },
      });

      const scheduleDescription = jobSchedule.hour === -1
        ? "every hour"
        : `daily at ${timeInput}`;

      return `Successfully scheduled status update ${scheduleDescription}. Job ID: ${jobId}`;
    } catch (error) {
      console.log(error?.message);
      return `Error: ${error.message}`;
    }
  },
});

const updateScheduledJobTool = new DynamicTool({
  name: "updateScheduledJob",
  description: "Updates an existing scheduled job. Provide the cronJobId from MongoDB (can be obtained using the listScheduledJobsTool) and the new schedule in the format 'cronJobId;HH:mm;Message;PhoneNumber' or 'cronJobId;hourly;Message;PhoneNumber'. Returns success/failure message.",
  func: async (input) => {
      try {
          console.log("updateScheduledJob called", input);

          if (!input || typeof input !== 'string') {
              throw new Error("Input must be a string in the format 'jobId;HH:mm;Message;PhoneNumber' or 'jobId;hourly;Message;PhoneNumber'.");
          }

          const [jobId, time, message, phoneNumber] = input.split(';').map(item => item.trim());

          if (!jobId || !time || !message || !phoneNumber) {
              throw new Error("Input must include job ID, time (HH:mm or 'hourly'), message, and phone number separated by semicolons.");
          }

          let hour, minute;
          if (time.toLowerCase() === 'hourly') {
              // Schedule the job to run every hour at minute 0
              hour = -1; // -1 means every hour
              minute = 0;
          } else {
              // Handle daily scheduling
              const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.test(time);
              if (!timeMatch) {
                  throw new Error("Time must be in HH:mm 24-hour format or 'hourly'.");
              }
              [hour, minute] = time.split(':').map(num => parseInt(num, 10));
          }

          // Update the cron job on cron-job.org
          const updates = {
              title: `Status Update ${phoneNumber} - ${message.substring(0, 30)}...`,
              url: `${process.env.BASE_URL}/api/scheduled-jobs/${jobId}`,
              schedule: {
                  timezone: "Asia/Karachi",
                  hours: hour === -1 ? [-1] : [hour],
                  minutes: [minute],
                  mdays: [-1],  // -1 means every day
                  months: [-1], // -1 means every month
                  wdays: [-1]   // -1 means every weekday
              }
          };
          const cronJobResponse = await updateCronJob(jobId, updates);

          // Update the job details in MongoDB
          const scheduledJobsCollection = await getScheduledJobsCollection();
          await scheduledJobsCollection.updateOne(
              { jobId },
              {
                  $set: {
                      message,
                      phoneNumber,
                      schedule: { hour, minute },
                      nextRun: hour === -1 ? new Date().setMinutes(0, 0, 0) : new Date().setHours(hour, minute, 0, 0)
                  }
              }
          );

          return `Successfully updated job ${jobId} to run ${time === 'hourly' ? 'every hour' : `at ${time}`}.`;
      } catch (error) {
          console.error(`Error updating job: ${error.message}`);
          return `Error: ${error.message}`;
      }
  },
});

const deleteScheduledJobTool = new DynamicTool({
  name: "deleteScheduledJob",
  description: "Deletes an existing scheduled job. Provide the cronJobId from MongoDB (can be obtained using the listScheduledJobsTool). Returns success/failure message.",
  func: async (input) => {
      try {
          console.log("deleteScheduledJob called", input);

          if (!input || typeof input !== 'string') {
              throw new Error("Input must be a job ID.");
          }

          const jobId = input.trim();

          // Delete the cron job on cron-job.org
          await deleteCronJob(jobId);

          // Delete the job details from MongoDB
          const scheduledJobsCollection = await getScheduledJobsCollection();
          await scheduledJobsCollection.deleteOne({ jobId });

          // console.log(`Successfully deleted job ${jobId}`);
          return `Successfully deleted job ${jobId}.`;
      } catch (error) {
          console.error(`Error deleting job: ${error.message}`);
          return `Error: ${error.message}`;
      }
  },
});

const listScheduledJobsTool = new DynamicTool({
  name: "listScheduledJobs",
  description: "Lists scheduled jobs for a specific phone number. Provide the phone number as input. Returns a list of job IDs, cronJobIds, messages, and schedules.",
  func: async (input) => {
      try {
          console.log("listScheduledJobs called", input);

          // Input validation
          if (!input || typeof input !== 'string') {
              throw new Error("Input must be a phone number.");
          }

          const phoneNumber = input.trim();

          // Fetch jobs for the specified phone number from MongoDB
          const scheduledJobsCollection = await getScheduledJobsCollection();
          const jobs = await scheduledJobsCollection.find({ phoneNumber }).toArray();

          if (jobs.length === 0) {
              return `No scheduled jobs found for phone number ${phoneNumber}.`;
          }

          // Format the job details for the LLM
          const jobList = jobs.map(job => ({
              jobId: job.jobId,
              cronJobId: job.cronJobId,
              message: job.message,
              schedule: job.schedule.hour === -1 ? "Every hour" : `Daily at ${job.schedule.hour}:${job.schedule.minute}`,
              phoneNumber: job.phoneNumber
          }));

          console.log(jobList)

          return JSON.stringify(jobList, null, 2);
      } catch (error) {
          console.error(`Error listing jobs: ${error.message}`);
          return `Error: ${error.message}`;
      }
  },
});

module.exports = {
  scheduleStatusUpdateTool,
  addTwoNumbersTool,
  generateLinePlotTool,
  updateScheduledJobTool,
  deleteScheduledJobTool,
  listScheduledJobsTool
};