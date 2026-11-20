import { describe, expect, it, beforeEach } from "vitest";
import { DeadLetterQueue } from "../src/dlq/deadLetterQueue.js";
import { resetEventIds } from "../src/saga/events.js";
import {
  onboardingSteps,
  runOnboardingSaga,
} from "../src/saga/onboarding.js";
import { compensateCompletedSteps, runSaga } from "../src/saga/runSaga.js";
import { runOnboardingSagaWithDlq } from "../src/saga/runWithDlq.js";

beforeEach(() => {
  resetEventIds();
});

describe("runSaga (Week 2 Day 1: happy path)", () => {
  it("runs all onboarding steps in order and completes", async () => {
    const result = await runOnboardingSaga({
      employeeName: "Asha Khan",
      email: "asha@example.com",
      department: "sales",
    });

    expect(result.status).toBe("COMPLETED");
    expect(result.context).toMatchObject({
      employeeName: "Asha Khan",
      email: "asha@example.com",
      accountId: "acc_asha_khan",
      emailSent: true,
      department: "sales",
    });
    expect(result.steps.map((step) => step.status)).toEqual([
      "COMPLETED",
      "COMPLETED",
      "COMPLETED",
    ]);
  });

  it("stops on the first failure when earlier steps have no compensate", async () => {
    const result = await runSaga(
      [
        {
          id: "ok",
          name: "ok",
          async execute(ctx: { n: number }) {
            return { n: ctx.n + 1 };
          },
        },
        {
          id: "boom",
          name: "boom",
          async execute() {
            throw new Error("webhook failed");
          },
        },
        {
          id: "never",
          name: "never",
          async execute(ctx: { n: number }) {
            return ctx;
          },
        },
      ],
      { n: 0 },
    );

    expect(result.status).toBe("FAILED");
    expect(result.steps[0]?.status).toBe("COMPLETED");
    expect(result.steps[1]).toMatchObject({ status: "FAILED", error: "webhook failed" });
    expect(result.steps[2]?.status).toBe("PENDING");
  });
});

describe("compensateCompletedSteps (Week 2 Day 2)", () => {
  it("undoes completed steps in reverse order", async () => {
    const steps = onboardingSteps("sales");
    const run = await runSaga(steps, {
      employeeName: "Asha Khan",
      email: "asha@example.com",
    });

    const rolled = await compensateCompletedSteps(steps, run);

    expect(rolled.status).toBe("ROLLED_BACK");
    expect(rolled.compensatedStepIds).toEqual([
      "assign-department",
      "send-welcome-email",
      "create-account",
    ]);
    expect(rolled.context.compensations).toEqual([
      "removed-department",
      "cancelled-welcome-email",
      "deleted-account",
    ]);
  });
});

describe("runSaga auto-rollback (Week 2 Day 3)", () => {
  it("rolls back automatically when assign-department webhook fails", async () => {
    const result = await runOnboardingSaga({
      employeeName: "Asha Khan",
      email: "asha@example.com",
      department: "sales",
      failAssignDepartment: true,
    });

    expect(result.status).toBe("ROLLED_BACK");
    expect(result.failedStepId).toBe("assign-department");
    expect(result.compensatedStepIds).toEqual([
      "send-welcome-email",
      "create-account",
    ]);
    expect(result.steps.map((step) => step.status)).toEqual([
      "COMPENSATED",
      "COMPENSATED",
      "FAILED",
    ]);
  });
});

describe("events + DLQ (Week 2 Day 4)", () => {
  it("emits the shared team event types on success", async () => {
    const result = await runOnboardingSagaWithDlq({
      employeeName: "Asha Khan",
      email: "asha@example.com",
      tenantId: "acme",
      workflowId: "employee-onboarding",
      executionId: "exec_asha",
    });

    expect(result.status).toBe("COMPLETED");
    expect(result.events.map((event) => event.eventType)).toEqual([
      "WORKFLOW_STARTED",
      "STEP_STARTED",
      "STEP_COMPLETED",
      "STEP_STARTED",
      "STEP_COMPLETED",
      "STEP_STARTED",
      "STEP_COMPLETED",
      "WORKFLOW_COMPLETED",
    ]);
    expect(result.events[0]).toMatchObject({
      tenantId: "acme",
      workflowId: "employee-onboarding",
      executionId: "exec_asha",
      status: "RUNNING",
    });
    expect(result.deadLetterId).toBeUndefined();
  });

  it("emits compensation events and writes a DLQ letter on rollback", async () => {
    const dlq = new DeadLetterQueue();
    const result = await runOnboardingSagaWithDlq(
      {
        employeeName: "Asha Khan",
        email: "asha@example.com",
        failAssignDepartment: true,
        tenantId: "acme",
        executionId: "exec_asha_fail",
      },
      dlq,
    );

    expect(result.status).toBe("ROLLED_BACK");
    expect(result.deadLetterId).toBe("dlq_1");
    expect(result.events.map((event) => event.eventType)).toContain("STEP_FAILED");
    expect(result.events.map((event) => event.eventType)).toContain("COMPENSATION_STARTED");
    expect(result.events.map((event) => event.eventType)).toContain("COMPENSATION_COMPLETED");
    expect(result.events.map((event) => event.eventType)).toContain("WORKFLOW_FAILED");
    expect(dlq.events.map((event) => event.type)).toEqual(["step.dead"]);
    expect(dlq.list("acme")[0]).toMatchObject({
      nodeId: "assign-department",
      workflowRunId: "exec_asha_fail",
      status: "pending_review",
    });
  });
});

describe("Week 2 Day 5 final checks", () => {
  it("verifies success path end to end", async () => {
    const result = await runOnboardingSagaWithDlq({
      employeeName: "Asha Khan",
      email: "asha@example.com",
      department: "sales",
    });
    expect(result.status).toBe("COMPLETED");
    expect(result.context.department).toBe("sales");
    expect(result.events.at(-1)?.eventType).toBe("WORKFLOW_COMPLETED");
  });

  it("verifies mid-fail rollback end to end", async () => {
    const dlq = new DeadLetterQueue();
    const result = await runOnboardingSagaWithDlq(
      {
        employeeName: "Asha Khan",
        email: "asha@example.com",
        failAssignDepartment: true,
      },
      dlq,
    );
    expect(result.status).toBe("ROLLED_BACK");
    expect(result.context.accountId).toBeUndefined();
    expect(result.deadLetterId).toBeDefined();
  });

  it("records compensation failure without finishing rollback", async () => {
    const dlq = new DeadLetterQueue();
    const result = await runOnboardingSagaWithDlq(
      {
        employeeName: "Asha Khan",
        email: "asha@example.com",
        failAssignDepartment: true,
        failEmailCompensation: true,
        tenantId: "acme",
      },
      dlq,
    );

    expect(result.status).toBe("FAILED");
    expect(result.error).toMatch(/email compensation webhook failed/i);
    expect(result.events.map((event) => event.eventType)).toContain("COMPENSATION_FAILED");
    expect(result.steps.map((step) => step.status)).toEqual([
      "COMPLETED",
      "COMPENSATION_FAILED",
      "FAILED",
    ]);
    expect(result.context.accountId).toBe("acc_asha_khan");
    expect(result.deadLetterId).toBe("dlq_1");
  });
});
