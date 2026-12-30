import { sweepLeftoverContainers } from "../container/runInContainer.js";
import { createExecutionServer } from "./executionService.js";

const port = Number(process.env.PORT ?? 4000);
const host = process.env.HOST ?? "127.0.0.1";

async function main() {
  // Day 3: remove leftovers from a previous crash before accepting new jobs.
  try {
    const sweep = await sweepLeftoverContainers();
    if (sweep.removed.length > 0) {
      console.log(`Startup sweep removed ${sweep.removed.length} leftover container(s)`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`Startup sweep skipped: ${message}`);
  }

  const server = createExecutionServer();
  server.listen(port, host, () => {
    console.log(`Execution service listening on http://${host}:${port}`);
    console.log("POST /execute  |  GET /health");
  });
}

main();
