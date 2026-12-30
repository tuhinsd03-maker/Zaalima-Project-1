import { describe, expect, it } from "vitest";
import { DeadLetterQueue } from "../src/dlq/deadLetterQueue.js";
import { runStepWithRecovery } from "../src/executeStep.js";
import { StepError } from "../src/retry/retry.js";
import { runUserScript } from "../src/sandbox/runUserScript.js";

const policy = { maxAttempts: 3, baseDelayMs: 1000, maxDelayMs: 8000, factor: 2 };
const noWait = { sleep: async () => {}, random: () => 1 };

const job = {
  tenantId: "acme",
  workflowRunId: "run_1",
  nodeId: "send-welcome-email",
  payload: { email: "asha@example.com" },
};

describe("failure recovery", () => {
  it("recovers when the email API fails twice and then succeeds", async () => {
    const dlq = new DeadLetterQueue();
    let calls = 0;
    const result = await runStepWithRecovery(
      job,
      async () => {
        calls += 1;
        if (calls < 3) throw new StepError("email api down", 503);
        return "sent";
      },
      dlq,
      policy,
      noWait,
    );

    expect(result).toEqual({ ok: true, value: "sent", attempts: 3 });
    expect(dlq.list()).toEqual([]);
    expect(dlq.events).toEqual([]);
  });

  it("sends a step to the DLQ when every retry fails", async () => {
    const dlq = new DeadLetterQueue();
    const result = await runStepWithRecovery(
      job,
      async () => {
        throw new StepError("still down", 500);
      },
      dlq,
      policy,
      noWait,
    );

    expect(result).toMatchObject({ ok: false, attempts: 3, error: "still down" });
    expect(dlq.events.map((event) => event.type)).toEqual(["step.dead"]);
    expect(dlq.list("acme")[0]).toMatchObject({
      nodeId: "send-welcome-email",
      payload: { email: "asha@example.com" },
      attempts: 3,
      status: "pending_review",
    });
  });

  it("sends a 400 to the DLQ on the first attempt", async () => {
    const dlq = new DeadLetterQueue();
    let calls = 0;
    const result = await runStepWithRecovery(
      job,
      async () => {
        calls += 1;
        throw new StepError("invalid email", 400);
      },
      dlq,
      policy,
      noWait,
    );

    expect(calls).toBe(1);
    expect(result).toMatchObject({ ok: false, attempts: 1, error: "invalid email" });
    expect(dlq.list()[0]?.attempts).toBe(1);
  });

  it("replays a dead letter after the API is fixed", async () => {
    const dlq = new DeadLetterQueue();
    await runStepWithRecovery(
      job,
      async () => {
        throw new StepError("still down", 503);
      },
      dlq,
      policy,
      noWait,
    );

    const letter = dlq.takeForReplay(dlq.list()[0]!.id);
    expect(letter?.status).toBe("replayed");

    const again = await runStepWithRecovery(
      { ...job, payload: letter?.payload, workflowRunId: "run_1_replay" },
      async () => "sent",
      dlq,
      policy,
      noWait,
    );

    expect(again).toMatchObject({ ok: true, value: "sent", attempts: 1 });
    expect(dlq.list().filter((item) => item.status === "pending_review")).toHaveLength(0);
  });

  it("stores a sandbox timeout once and does not retry it", async () => {
    const dlq = new DeadLetterQueue();
    let calls = 0;
    const result = await runStepWithRecovery(
      { ...job, nodeId: "clean-data", payload: { name: "Asha" } },
      async (_attempt, payload) => {
        calls += 1;
        const script = await runUserScript("while (true) {}", payload, { timeoutMs: 200 });
        if (!script.ok) throw new Error(script.error);
        return script.result;
      },
      dlq,
      policy,
      noWait,
    );

    expect(calls).toBe(1);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/timed out/i);
    expect(dlq.list("acme")).toHaveLength(1);
    expect(dlq.events).toHaveLength(1);
  }, 10000);
});
