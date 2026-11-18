const crypto = require("crypto");
const adminAuth = (req, res, next) => {
    const adminSecret = process.env.ADMIN_SECRET;
    const providedSecret = req.headers["x-admin-secret"];

    if (!adminSecret) {
        return res.status(500).json({
            message: "Admin authentication is not configured"
        });
    }

    if (typeof providedSecret !== "string") {
        return res.status(401).json({
            message: "Admin secret is required"
        });
    }

    const expected = Buffer.from(adminSecret);
    const provided = Buffer.from(providedSecret);

    if (
        expected.length !== provided.length ||
        !crypto.timingSafeEqual(expected, provided)
    ) {
        return res.status(403).json({
            message: "Invalid admin secret"
        });
    }

    next();
};

module.exports = adminAuth;