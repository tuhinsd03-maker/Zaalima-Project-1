const http = require("node:http");
const { timingSafeEqual } = require("node:crypto");
const { runUserScript } = require("./runUserScript");

const HOST = process.env.SANDBOX_HOST || "127.0.0.1";
const PORT = Number(process.env.SANDBOX_PORT || 4001);
const INTERNAL_TOKEN = process.env.SANDBOX_INTERNAL_TOKEN;
const MAX_BODY_BYTES = 160 * 1024;
const MAX_ACTIVE_RUNS = 4;
let activeRuns = 0;

if (!INTERNAL_TOKEN) throw new Error("SANDBOX_INTERNAL_TOKEN is required");
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error("SANDBOX_PORT is invalid");
}

const isAuthorized = (request) => {
    const value = request.headers.authorization;
    if (typeof value !== "string" || !value.startsWith("Bearer ")) return false;
    const supplied = Buffer.from(value.slice(7));
    const expected = Buffer.from(INTERNAL_TOKEN);
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
};

const sendJson = (response, status, body) => {
    const payload = JSON.stringify(body);
    response.writeHead(status, {
        "content-type": "application/json; charset=utf-8",
        "content-length": Buffer.byteLength(payload),
        "cache-control": "no-store"
    });
    response.end(payload);
};

const readJsonBody = (request) => new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", chunk => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
            reject(new Error("request body is too large"));
            request.resume();
            return;
        }
        chunks.push(chunk);
    });
    request.on("end", () => {
        try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
            reject(new Error("request body must be valid JSON"));
        }
    });
    request.on("error", () => reject(new Error("request body could not be read")));
});

const server = http.createServer(async (request, response) => {
    const pathname = new URL(request.url || "/", "http://127.0.0.1").pathname;
    if (!isAuthorized(request)) {
        sendJson(response, 401, { error: "unauthorized" });
        return;
    }

    if (pathname === "/health" && request.method === "GET") {
        sendJson(response, 200, { status: "ok" });
        return;
    }
    if (pathname !== "/transform" || request.method !== "POST") {
        sendJson(response, 404, { error: "not found" });
        return;
    }
    if (activeRuns >= MAX_ACTIVE_RUNS) {
        sendJson(response, 503, { error: "sandbox capacity reached" });
        return;
    }

    let body;
    try {
        body = await readJsonBody(request);
    } catch (error) {
        sendJson(response, 400, { error: error.message });
        return;
    }
    if (
        !body || typeof body !== "object" || Array.isArray(body) ||
        typeof body.code !== "string" || !Object.prototype.hasOwnProperty.call(body, "input")
    ) {
        sendJson(response, 400, { error: "code and input are required" });
        return;
    }

    activeRuns++;
    try {
        const result = await runUserScript(body.code, body.input);
        sendJson(response, result.ok ? 200 : 422, result);
    } catch {
        sendJson(response, 500, { error: "sandbox execution service failed" });
    } finally {
        activeRuns--;
    }
});

server.listen(PORT, HOST);
server.on("error", error => {
    console.error("Sandbox listener failed:", error.code || "unknown error");
    process.exit(1);
});

const shutdown = () => server.close(() => process.exit(0));
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
