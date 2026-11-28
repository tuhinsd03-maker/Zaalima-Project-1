import { runInContainer } from "./container/runInContainer.js";
import { DeadLetterQueue } from "./dlq/deadLetterQueue.js";
import { runStepWithRecovery } from "./executeStep.js";
import { StepError, executeWithRetry } from "./retry/retry.js";
import { onboardingSteps, runOnboardingSaga } from "./saga/onboarding.js";
import { compensateCompletedSteps } from "./saga/runSaga.js";
import { runOnboardingSagaWithDlq } from "./saga/runWithDlq.js";
import { runUserScript } from "./sandbox/runUserScript.js";

const input = { name: "Asha", email: "asha@example.com", password: "secret" };

async function main() {
  console.log("1) Good script (keep only name + email):");
  console.log(
    await runUserScript(
      'log("cleaning", input.name); return { name: input.name, email: input.email };',
      input,
    ),
  );

  console.log("\n2) Infinite loop (should time out):");
  console.log(await runUserScript("while (true) {}", input, { timeoutMs: 300 }));

  console.log("\n3) Try to read server secrets (should fail):");
  console.log(await runUserScript("return process.env;", input));

  console.log("\n4) Huge output (should fail):");
  console.log(
    await runUserScript('return "x".repeat(200000);', input, {
      maxOutputBytes: 1000,
    }),
  );

  console.log("\n5) Email API fails twice, then succeeds (retry):");
  let emailTries = 0;
  console.log(
    await executeWithRetry(
      async (attempt) => {
        emailTries = attempt;
        if (attempt < 3) throw new StepError("email api down", 503);
        return "welcome email sent";
      },
      { maxAttempts: 4, baseDelayMs: 1, maxDelayMs: 8 },
    ),
  );
  console.log("attempts used:", emailTries);

  console.log("\n6) Bad email (400) is not retried:");
  console.log(
    await executeWithRetry(async () => {
      throw new StepError("invalid email", 400);
    }),
  );

  console.log("\n7) Email keeps failing, so the job goes to the DLQ:");
  const dlq = new DeadLetterQueue();
  console.log(
    await runStepWithRecovery(
      {
        tenantId: "acme",
        workflowRunId: "run_1",
        nodeId: "send-welcome-email",
        payload: { email: "asha@example.com" },
      },
      async () => {
        throw new StepError("email api down", 503);
      },
      dlq,
      { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 4 },
    ),
  );
  console.log("dead letters:", dlq.list("acme"));
  console.log("saga event:", dlq.events.map((event) => event.type));

  console.log("\n8) Saga happy path (account → email → department):");
  console.log(
    await runOnboardingSaga({
      employeeName: "Asha Khan",
      email: "asha@example.com",
      department: "sales",
    }),
  );

  console.log("\n9) Compensation undoes completed steps (newest first):");
  {
    const steps = onboardingSteps("sales");
    const run = await runOnboardingSaga({
      employeeName: "Asha Khan",
      email: "asha@example.com",
      department: "sales",
    });
    console.log(await compensateCompletedSteps(steps, run));
  }

  console.log("\n10) Day 3: department webhook fails → auto rollback:");
  console.log(
    await runOnboardingSaga({
      employeeName: "Asha Khan",
      email: "asha@example.com",
      department: "sales",
      failAssignDepartment: true,
    }),
  );

  console.log("\n11) Day 4/5: events + DLQ on rollback:");
  {
    const sagaDlq = new DeadLetterQueue();
    const result = await runOnboardingSagaWithDlq(
      {
        employeeName: "Asha Khan",
        email: "asha@example.com",
        failAssignDepartment: true,
        tenantId: "acme",
        executionId: "exec_demo",
      },
      sagaDlq,
    );
    console.log({
      status: result.status,
      compensatedStepIds: result.compensatedStepIds,
      deadLetterId: result.deadLetterId,
      eventTypes: result.events.map((event) => event.eventType),
    });
  }

  console.log("\n12) Week 3 Day 1: run command inside a container:");
  console.log(
    await runInContainer({
      image: "alpine:3.20",
      command: ["echo", "week3-day1"],
    }),
  );

  console.log("\n13) Week 3 Day 2: long job is stopped at the timeout:");
  console.log(
    await runInContainer({
      image: "alpine:3.20",
      command: ["sleep", "60"],
      timeoutMs: 4_000,
    }),
  );

  console.log("\n14) Week 3 Day 3: bad image name → start failure, nothing left behind:");
  console.log(
    await runInContainer({
      image: "Bad Image!!",
    }),
  );

  console.log("\n15) Week 3 Day 3: command does not exist → failed run, container removed:");
  console.log(
    await runInContainer({
      image: "alpine:3.20",
      command: ["no-such-command-zalima"],
    }),
  );

  console.log("\n16) Week 3 Day 4: job uses 200 MB but the limit is 32 MB → killed (exit 137):");
  console.log(
    await runInContainer({
      image: "alpine:3.20",
      command: ["sh", "-c", 'x=$(head -c 200000000 /dev/zero | tr "\\0" a); echo ${#x}'],
      limits: { memoryMb: 32 },
    }),
  );
}

main();
