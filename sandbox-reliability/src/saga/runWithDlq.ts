import { DeadLetterQueue } from "../dlq/deadLetterQueue.js";
import type { WorkflowEvent } from "./events.js";
import { onboardingSteps, type OnboardingContext } from "./onboarding.js";
import { runSaga, type SagaRunResult } from "./runSaga.js";

export type OnboardingRunInput = {
  employeeName: string;
  email: string;
  department?: string;
  failAssignDepartment?: boolean;
  /** When true, sendWelcomeEmail compensate throws (Day 5 case). */
  failEmailCompensation?: boolean;
  tenantId?: string;
  workflowId?: string;
  executionId?: string;
};

export type OnboardingRunResult = SagaRunResult<OnboardingContext> & {
  events: WorkflowEvent[];
  deadLetterId?: string;
};

/**
 * Runs the onboarding saga, emits shared workflow events,
 * and writes a DLQ letter when the saga fails or rolls back.
 */
export async function runOnboardingSagaWithDlq(
  input: OnboardingRunInput,
  dlq?: DeadLetterQueue,
): Promise<OnboardingRunResult> {
  const tenantId = input.tenantId ?? "acme";
  const workflowId = input.workflowId ?? "employee-onboarding";
  const executionId =
    input.executionId ?? `exec_${input.employeeName.toLowerCase().replace(/\s+/g, "_")}`;

  const steps = onboardingSteps({
    department: input.department,
    failAssignDepartment: input.failAssignDepartment,
    failEmailCompensation: input.failEmailCompensation,
  });

  const collected: WorkflowEvent[] = [];
  const result = await runSaga(
    steps,
    {
      employeeName: input.employeeName,
      email: input.email,
    },
    {
      meta: { tenantId, workflowId, executionId },
      onEvent: (event) => collected.push(event),
    },
  );

  const events = result.events ?? collected;
  const failed =
    result.status === "FAILED" || result.status === "ROLLED_BACK";

  if (!failed || !dlq) {
    return { ...result, events };
  }

  const letter = dlq.add({
    tenantId,
    workflowRunId: executionId,
    nodeId: result.failedStepId ?? "saga",
    payload: {
      employeeName: input.employeeName,
      email: input.email,
      department: input.department,
      compensatedStepIds: result.compensatedStepIds ?? [],
      events: events.map((event) => event.eventType),
    },
    lastError: result.error ?? "saga failed",
    attempts: 1,
  });

  return { ...result, events, deadLetterId: letter.id };
}
