
const fs = require("fs");

function logEvent(event) {
    const logData = {
        ...event,
        loggedAt: new Date().toISOString()
    };

    fs.appendFileSync(
        "execution.log",
        JSON.stringify(logData) + "\n"
    );

    console.log("EXECUTION LOG:", logData);
}

module.exports = { logEvent };
