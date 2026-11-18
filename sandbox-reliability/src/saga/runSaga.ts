export type SagaStatus =
  | "PENDING"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "COMPENSATING"
  | "ROLLED_BACK";

export type StepStatus =
  | "PENDING"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "COMPENSATED";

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
  /** Undoes the step. Used after a later step fails (Day 3 wires this automatically). */
  compensate?: (context: TContext) => Promise<TContext>;
};

export type SagaRunResult<TContext> = {
  status: SagaStatus;
  context: TContext;
  steps: SagaStepResult[];
};

export type CompensationResult<TContext> = {
  status: "ROLLED_BACK" | "COMPENSATING";
  context: TContext;
  steps: SagaStepResult[];
  compensatedStepIds: string[];
};

/**
 * Runs saga steps in order (happy path).
 * On failure today it still stops without auto-rollback.
 * Use `compensateCompletedSteps` to undo finished steps (Day 2).
 * Day 3 will call that automatically when a later step fails.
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

/**
 * Runs compensate() for every COMPLETED step, newest first.
 * Example: department → email → account.
 */
export async function compensateCompletedSteps<TContext>(
  steps: SagaStep<TContext>[],
  run: SagaRunResult<TContext>,
): Promise<CompensationResult<TContext>> {
  let context = run.context;
  const results = run.steps.map((step) => ({ ...step }));
  const compensatedStepIds: string[] = [];

  for (let i = steps.length - 1; i >= 0; i--) {
    if (results[i]?.status !== "COMPLETED") continue;
    const step = steps[i]!;
    if (!step.compensate) continue;

    context = await step.compensate(context);
    results[i] = { ...results[i]!, status: "COMPENSATED", output: context };
    compensatedStepIds.push(step.id);
  }

  return {
    status: "ROLLED_BACK",
    context,
    steps: results,
    compensatedStepIds,
  };
}
