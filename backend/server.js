require("dotenv").config();

const express = require("express");
const apiLimiter = require("./middleware/rateLimit");
const { connectDB } = require("./config/db");

const tenantRoutes = require("./routes/tenantRoutes");
const workflowRoutes = require("./routes/workflowRoutes");
const executionRoutes = require("./routes/executionRoutes");

const app = express();

app.use(apiLimiter);

app.use(express.json());

app.use("/api/tenant", tenantRoutes);
app.use("/api/workflows", workflowRoutes);
app.use("/api/executions", executionRoutes);

app.get("/", (req, res) => {
    res.status(200).json({
        message: "Zaalima Backend is running!",
        status: "online"
    });
});

const PORT = process.env.PORT || 3000;

const startServer = async () => {
    try {
        await connectDB();

        app.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
        });
    } catch (error) {
        console.error("Server startup failed:", error.message);
        process.exit(1);
    }
};

startServer();