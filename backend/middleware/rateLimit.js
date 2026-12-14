const rateLimit = require("express-rate-limit");

const configuredLimit = Number(process.env.API_RATE_LIMIT_MAX);
const configuredWindow = Number(process.env.API_RATE_LIMIT_WINDOW_MS);

const apiLimiter = rateLimit({
    windowMs: Number.isSafeInteger(configuredWindow) && configuredWindow > 0
        ? configuredWindow : 15 * 60 * 1000,
    limit: Number.isSafeInteger(configuredLimit) && configuredLimit > 0
        ? configuredLimit : 100,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
        message: "Too many requests. Please try again later."
    }
});

module.exports = apiLimiter;
