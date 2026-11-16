import { describe, expect, it } from "vitest";
import { runOnboardingSaga } from "../src/saga/onboarding.js";
import { runSaga } from "../src/saga/runSaga.js";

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
