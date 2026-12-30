import {
  createWorkflowEvent,
  type EventMeta,
  type WorkflowEvent,
} from "./events.js";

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
  | "COMPENSATED"
  | "COMPENSATION_FAILED";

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
  execute: (context: TContext) => Promise<TContext>;
  compensate?: (context: TContext) => Promise<TContext>;
};

export type SagaRunResult<TContext> = {
  status: SagaStatus;
  context: TContext;
  steps: SagaStepResult[];
  compensatedStepIds?: string[];
  failedStepId?: string;
  error?: string;
  events?: WorkflowEvent[];
};

export type CompensationResult<TContext> = {
  status: "ROLLED_BACK" | "COMPENSATING" | "FAILED";
  context: TContext;
  steps: SagaStepResult[];
  compensatedStepIds: string[];
  error?: string;
};

export type SagaOptions = {
  meta?: EventMeta;
  onEvent?: (event: WorkflowEvent) => void;
  now?: () => Date;
};

function emit(
  options: SagaOptions | undefined,
  events: WorkflowEvent[],
  eventType: Parameters<typeof createWorkflowEvent>[1],
  status: Parameters<typeof createWorkflowEvent>[2],
  data: Record<string, unknown> = {},
): void {
  if (!options?.meta) return;
  const event = createWorkflowEvent(
    options.meta,
    eventType,
    status,
    data,
    options.now?.() ?? new Date(),
  );
  events.push(event);
  options.onEvent?.(event);
}

/**
 * Runs saga steps in order.
 * On later-step failure, completed steps are undone newest-first.
 * Emits the shared team workflow events when `meta` is provided.
 */
export async function runSaga<TContext>(
  steps: SagaStep<TContext>[],
  initialContext: TContext,
  options: SagaOptions = {},
): Promise<SagaRunResult<TContext>> {
  let context = initialContext;
  const events: WorkflowEvent[] = [];
  const results: SagaStepResult[] = steps.map((step) => ({
    stepId: step.id,
    name: step.name,
    status: "PENDING" as const,
  }));

  emit(options, events, "WORKFLOW_STARTED", "RUNNING", {
    message: "Workflow execution started",
  });

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    results[i] = { ...results[i]!, status: "RUNNING" };
    emit(options, events, "STEP_STARTED", "RUNNING", {
      stepId: step.id,
      stepName: step.name,
    });

    try {
      context = await step.execute(context);
      results[i] = { ...results[i]!, status: "COMPLETED", output: context };
      emit(options, events, "STEP_COMPLETED", "COMPLETED", {
        stepId: step.id,
        stepName: step.name,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      results[i] = { ...results[i]!, status: "FAILED", error: message };
      emit(options, events, "STEP_FAILED", "FAILED", {
        stepId: step.id,
        stepName: step.name,
        error: message,
      });

      const rolled = await compensateCompletedSteps(
        steps,
        {
          status: "FAILED",
          context,
          steps: results,
          failedStepId: step.id,
          error: message,
        },
        options,
        events,
      );

      const finalStatus =
        rolled.status === "FAILED"
          ? "FAILED"
          : rolled.compensatedStepIds.length > 0
            ? "ROLLED_BACK"
            : "FAILED";

      emit(
        options,
        events,
        "WORKFLOW_FAILED",
        finalStatus === "ROLLED_BACK" ? "ROLLED_BACK" : "FAILED",
        {
          failedStepId: step.id,
          error: message,
          compensatedStepIds: rolled.compensatedStepIds,
          compensationError: rolled.error,
        },
      );

      return {
        status: finalStatus,
        context: rolled.context,
        steps: rolled.steps,
        compensatedStepIds: rolled.compensatedStepIds,
        failedStepId: step.id,
        error: rolled.error ?? message,
        events,
      };
    }
  }

  emit(options, events, "WORKFLOW_COMPLETED", "COMPLETED", {
    message: "Workflow execution completed",
  });

  return { status: "COMPLETED", context, steps: results, events };
}

/**
 * Runs compensate() for every COMPLETED step, newest first.
 */
export async function compensateCompletedSteps<TContext>(
  steps: SagaStep<TContext>[],
  run: SagaRunResult<TContext>,
  options: SagaOptions = {},
  events: WorkflowEvent[] = [],
): Promise<CompensationResult<TContext>> {
  let context = run.context;
  const results = run.steps.map((step) => ({ ...step }));
  const compensatedStepIds: string[] = [];

  const hasWork = results.some(
    (step, index) => step.status === "COMPLETED" && typeof steps[index]?.compensate === "function",
  );
  if (hasWork) {
    emit(options, events, "COMPENSATION_STARTED", "COMPENSATING", {
      message: "Compensation started",
    });
  }

  for (let i = steps.length - 1; i >= 0; i--) {
    if (results[i]?.status !== "COMPLETED") continue;
    const step = steps[i]!;
    if (!step.compensate) continue;

    try {
      context = await step.compensate(context);
      results[i] = { ...results[i]!, status: "COMPENSATED", output: context };
      compensatedStepIds.push(step.id);
      emit(options, events, "COMPENSATION_COMPLETED", "COMPENSATING", {
        stepId: step.id,
        stepName: step.name,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      results[i] = {
        ...results[i]!,
        status: "COMPENSATION_FAILED",
        error: message,
      };
      emit(options, events, "COMPENSATION_FAILED", "FAILED", {
        stepId: step.id,
        stepName: step.name,
        error: message,
      });
      return {
        status: "FAILED",
        context,
        steps: results,
        compensatedStepIds,
        error: message,
      };
    }
  }

  return {
    status: "ROLLED_BACK",
    context,
    steps: results,
    compensatedStepIds,
  };
}
