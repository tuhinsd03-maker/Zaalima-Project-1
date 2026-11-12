const express = require("express");

const app = express();

const PORT = 3000;

app.get("/", (req, res) => {
    res.send("Zaalima Workflow Engine Backend is running");
});

app.listen(PORT, () => {
    console.log('Server running on port ${PORT}');
});