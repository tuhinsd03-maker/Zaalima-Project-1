import { describe, expect, it } from "vitest";
import {
  onboardingSteps,
  runOnboardingSaga,
} from "../src/saga/onboarding.js";
import { compensateCompletedSteps, runSaga } from "../src/saga/runSaga.js";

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
    expect(result.steps.map((step) => step.stepId)).toEqual([
      "create-account",
      "send-welcome-email",
      "assign-department",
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

  it("passes context from one step to the next", async () => {
    const result = await runSaga(
      [
        {
          id: "a",
          name: "a",
          async execute(ctx: { values: string[] }) {
            return { values: [...ctx.values, "a"] };
          },
        },
        {
          id: "b",
          name: "b",
          async execute(ctx: { values: string[] }) {
            return { values: [...ctx.values, "b"] };
          },
        },
      ],
      { values: [] },
    );

    expect(result.status).toBe("COMPLETED");
    expect(result.context.values).toEqual(["a", "b"]);
  });
});

describe("compensateCompletedSteps (Week 2 Day 2)", () => {
  it("defines undo actions for each onboarding step", () => {
    const steps = onboardingSteps();
    expect(steps.every((step) => typeof step.compensate === "function")).toBe(true);
  });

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
    expect(rolled.context.accountId).toBeUndefined();
    expect(rolled.context.emailSent).toBeUndefined();
    expect(rolled.context.department).toBeUndefined();
    expect(rolled.context.compensations).toEqual([
      "removed-department",
      "cancelled-welcome-email",
      "deleted-account",
    ]);
    expect(rolled.steps.map((step) => step.status)).toEqual([
      "COMPENSATED",
      "COMPENSATED",
      "COMPENSATED",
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
    expect(result.error).toMatch(/department webhook failed/i);
    expect(result.compensatedStepIds).toEqual([
      "send-welcome-email",
      "create-account",
    ]);
    expect(result.steps.map((step) => step.status)).toEqual([
      "COMPENSATED",
      "COMPENSATED",
      "FAILED",
    ]);
    expect(result.context.accountId).toBeUndefined();
    expect(result.context.emailSent).toBeUndefined();
    expect(result.context.department).toBeUndefined();
    expect(result.context.compensations).toEqual([
      "cancelled-welcome-email",
      "deleted-account",
    ]);
  });

  it("keeps COMPLETED when the webhook does not fail", async () => {
    const result = await runOnboardingSaga({
      employeeName: "Asha Khan",
      email: "asha@example.com",
      failAssignDepartment: false,
    });
    expect(result.status).toBe("COMPLETED");
    expect(result.compensatedStepIds).toBeUndefined();
  });
});
