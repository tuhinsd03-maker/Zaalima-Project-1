import { describe, expect, it } from "vitest";
import {
  onboardingSteps,
  runOnboardingSaga,
  type OnboardingContext,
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

  it("stops on the first failure and marks later steps as pending", async () => {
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

  it("only compensates steps that completed, not the failed one", async () => {
    const steps = [
      ...onboardingSteps().slice(0, 2),
      {
        id: "assign-department",
        name: "Assign department",
        async execute(_context: OnboardingContext): Promise<OnboardingContext> {
          throw new Error("department webhook failed");
        },
        async compensate(context: OnboardingContext) {
          return context;
        },
      },
    ];

    const run = await runSaga(steps, {
      employeeName: "Asha Khan",
      email: "asha@example.com",
    } satisfies OnboardingContext);
    expect(run.status).toBe("FAILED");

    const rolled = await compensateCompletedSteps(steps, run);

    expect(rolled.compensatedStepIds).toEqual([
      "send-welcome-email",
      "create-account",
    ]);
    expect(rolled.steps[2]?.status).toBe("FAILED");
    expect(rolled.context.accountId).toBeUndefined();
    expect(rolled.context.emailSent).toBeUndefined();
  });
});
