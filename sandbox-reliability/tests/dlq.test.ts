import { describe, expect, it } from "vitest";
import { DeadLetterQueue } from "../src/dlq/deadLetterQueue.js";
import { runStepWithRecovery } from "../src/executeStep.js";
import { StepError } from "../src/retry/retry.js";

const sample = {
  tenantId: "acme",
  workflowRunId: "run_1",
  nodeId: "send-welcome-email",
  payload: { email: "asha@example.com" },
  lastError: "email api down",
  attempts: 3,
};

describe("DeadLetterQueue", () => {
  it("stores a failed job and records a step.dead event", () => {
    const dlq = new DeadLetterQueue();
    const letter = dlq.add(sample);

    expect(letter.status).toBe("pending_review");
    expect(letter.id).toBe("dlq_1");
    expect(dlq.list("acme")).toEqual([letter]);
    expect(dlq.events).toEqual([{ type: "step.dead", letter }]);
  });

  it("hides another tenant's jobs", () => {
    const dlq = new DeadLetterQueue();
    dlq.add(sample);
    dlq.add({ ...sample, tenantId: "other", workflowRunId: "run_2" });

    expect(dlq.list("acme")).toHaveLength(1);
    expect(dlq.list("other")[0]?.workflowRunId).toBe("run_2");
  });

  it("replays a pending letter once", () => {
    const dlq = new DeadLetterQueue();
    const letter = dlq.add(sample);

    expect(dlq.takeForReplay(letter.id)?.status).toBe("replayed");
    expect(dlq.takeForReplay(letter.id)).toBeUndefined();
  });

  it("discards a pending letter and then blocks replay", () => {
    const dlq = new DeadLetterQueue();
    const letter = dlq.add(sample);

    expect(dlq.discard(letter.id)?.status).toBe("discarded");
    expect(dlq.takeForReplay(letter.id)).toBeUndefined();
  });
});

describe("runStepWithRecovery", () => {
  const noWait = { sleep: async () => {}, random: () => 1 };

  it("does not write to the DLQ when a retry succeeds", async () => {
    const dlq = new DeadLetterQueue();
    let calls = 0;
    const result = await runStepWithRecovery(
      sample,
      async () => {
        calls += 1;
        if (calls < 3) throw new StepError("email api down", 503);
        return "sent";
      },
      dlq,
      { maxAttempts: 3 },
      noWait,
    );

    expect(result).toEqual({ ok: true, value: "sent", attempts: 3 });
    expect(dlq.list()).toEqual([]);
  });

  it("saves the job after the last retry fails", async () => {
    const dlq = new DeadLetterQueue();
    const result = await runStepWithRecovery(
      sample,
      async () => {
        throw new StepError("still down", 500);
      },
      dlq,
      { maxAttempts: 3 },
      noWait,
    );

    expect(result).toMatchObject({ ok: false, attempts: 3, error: "still down" });
    expect(dlq.list("acme")[0]).toMatchObject({
      payload: { email: "asha@example.com" },
      lastError: "still down",
      attempts: 3,
      status: "pending_review",
    });
    expect(dlq.events).toHaveLength(1);
  });
});
