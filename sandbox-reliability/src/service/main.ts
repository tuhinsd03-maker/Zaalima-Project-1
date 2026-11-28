import { createExecutionServer } from "./executionService.js";

const port = Number(process.env.PORT ?? 4000);
const host = process.env.HOST ?? "127.0.0.1";

const server = createExecutionServer();
server.listen(port, host, () => {
  console.log(`Execution service listening on http://${host}:${port}`);
  console.log("POST /execute  |  GET /health");
});
