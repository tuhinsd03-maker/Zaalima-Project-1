export type SagaStatus =
  | "PENDING"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "COMPENSATING"
  | "ROLLED_BACK";

export type StepStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";

export type SagaStepResult = {
  stepId: string;
  name: string;
  status: StepStatus;
  output?: unknown;
  error?: string;
};

export type SagaStep<TContext> = {
  id: string;
  name: string;
  /** Runs the step. May update and return context for the next step. */
  execute: (context: TContext) => Promise<TContext>;
};

export type SagaRunResult<TContext> = {
  status: SagaStatus;
  context: TContext;
  steps: SagaStepResult[];
};

/**
 * Week 2 Day 1: run steps in order (happy path).
 * Compensation / rollback comes on Day 2–3.
 */
export async function runSaga<TContext>(
  steps: SagaStep<TContext>[],
  initialContext: TContext,
): Promise<SagaRunResult<TContext>> {
  let context = initialContext;
  const results: SagaStepResult[] = steps.map((step) => ({
    stepId: step.id,
    name: step.name,
    status: "PENDING" as const,
  }));

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    results[i] = { ...results[i]!, status: "RUNNING" };
    try {
      context = await step.execute(context);
      results[i] = { ...results[i]!, status: "COMPLETED", output: context };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      results[i] = { ...results[i]!, status: "FAILED", error: message };
      return { status: "FAILED", context, steps: results };
    }
  }

  return { status: "COMPLETED", context, steps: results };
}
