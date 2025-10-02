const { MongoClient } = require("mongodb");
require('dotenv').config();

const client = new MongoClient(process.env.MONGODB_ATLAS_CLUSTER_URI || "");


function getLongHistoryCollection() {
    return client.db(process.env.MONGO_DB_NAME).collection(process.env.MONGO_LONG_HISTORY_COLLECTION);
}

function getDataCollection() {
    return client.db(process.env.MONGO_DB_NAME).collection('data');
}

function getAlertCollection() {
    return client.db(process.env.MONGO_DB_NAME).collection('alerts');
}

function getModelCollection() {
    return client.db(process.env.MONGO_DB_NAME).collection('model');
}

function getHistoryCollection() {
    return client.db(process.env.MONGO_DB_NAME).collection(process.env.MONGO_HISTORY_COLLECTION);
}

function getScheduledJobsCollection() {
    return client.db(process.env.MONGO_DB_NAME).collection('scheduled_jobs');
}

function getPersonalDataCollection() {
    return client.db(process.env.MONGO_DB_NAME).collection('personal_information');
}

function getResponseTrackingCollection() {
    return client.db(process.env.MONGO_DB_NAME).collection('response_tracking');
}

function getSummaryTrackingCollection() {
    return client.db(process.env.MONGO_DB_NAME).collection('summary_tracking');
}

module.exports = { 
    getModelCollection, 
    getPersonalDataCollection, 
    getScheduledJobsCollection, 
    getDataCollection, 
    getLongHistoryCollection, 
    getHistoryCollection, 
    getAlertCollection,
    getResponseTrackingCollection,
    getSummaryTrackingCollection
};
