const dotenv = require('dotenv');
const { OpenAIAssistantRunnable } = require("langchain/experimental/openai_assistant");
dotenv.config();

const dataInterpreter = new OpenAIAssistantRunnable({
    assistantId: "asst_WyOWemAcqX6ZxEB0Q57ndDRb", //Copy of analysis for replay
});

const reviewer = new OpenAIAssistantRunnable({
    assistantId: "asst_XanY4inKMTfsahX1XbHycAYI", //reviewer
});

const modelChoice = new OpenAIAssistantRunnable({
    assistantId: "asst_39JGd9YZmIDJOxMNXMsftEQX", //model choice
});

const promptChoiceAssistant = new OpenAIAssistantRunnable({
    assistantId: "asst_7m2q8fuxo3uS1B7YkyGhl4xm", //prompt choice
});

const promptAndModelAssistant = new OpenAIAssistantRunnable({
    assistantId: "asst_kedereniPSxBLYFeAxhbR4Rs", //prompt and model choice
});

const summaryDifference = new OpenAIAssistantRunnable({
    assistantId: "asst_HLbwFfcbPGo3hrWfpoxWNXcF", //summary difference
});

async function interpretData(data) {

    const response = await dataInterpreter.invoke({
        content: data
    })
    
    return await response[0].content[0].text.value
}

async function selectModel(data) {
    try {

        let response = await modelChoice.invoke({
            content: data
        })
        
        response = await response[0].content[0].text.value
        response = JSON.parse(response)['model']
        return response
    } catch (error) {
        return "gpt-4o-mini"
    }
}

async function promptChoice(data) {
    try {

        let response = await promptChoiceAssistant.invoke({
            content: data
        })
        
        response = await response[0].content[0].text.value
        response = JSON.parse(response)['prompt']
        return response
    } catch (error) {
        return true
    }
}

async function isSummaryNew(data) {
    try {

        let response = await summaryDifference.invoke({
            content: data
        })
        
        response = await response[0].content[0].text.value
        response = JSON.parse(response)['difference'] || "yes"
        return response == "yes" ? true : false
    } catch (error) {
        return true
    }
}

async function promptAndModelChoice(data) {
    try {

        let response = await promptAndModelAssistant.invoke({
            content: data
        })
        
        response = await response[0].content[0].text.value
        let model = JSON.parse(response)['model'] || "gpt-4o-mini";
        let choice = JSON.parse(response)['prompt'] || true;
        return { model, choice }
    } catch (error) {
        return { model: "gpt-4o-mini", choice: true }
    }
}

async function reviewResponse(data) {

    const response = await reviewer.invoke({
        content: data
    })

    return await response[0].content[0].text.value
}

module.exports = { interpretData, reviewResponse, selectModel, promptChoice, promptAndModelChoice, isSummaryNew }