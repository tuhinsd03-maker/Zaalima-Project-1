
const WebSocket = require("ws");

const SERVER_URL = "ws://localhost:8080";
const RECONNECT_DELAY = 3000;

let client;
let reconnectAttempts = 0;
let manuallyClosed = false;

function connect() {
    console.log("Connecting to server...");

    client = new WebSocket(SERVER_URL);

    client.on("open", () => {
        console.log("Connected to Server!");
        reconnectAttempts = 0;
    });

    client.on("message", (data) => {
        console.log("Server Response:", data.toString());
    });

    client.on("close", () => {
        console.log("Server disconnected!");

        if (!manuallyClosed) {
            reconnectAttempts++;

            console.log(
                `Reconnecting in 3 seconds... Attempt ${reconnectAttempts}`
            );

            setTimeout(connect, RECONNECT_DELAY);
        }
    });

    client.on("error", (error) => {
        console.log("Connection Error:", error.message);
    });
}

connect();

process.on("SIGINT", () => {
    console.log("Client stopped manually.");
    manuallyClosed = true;

    if (client) {
        client.close();
    }

    process.exit(0);
});
