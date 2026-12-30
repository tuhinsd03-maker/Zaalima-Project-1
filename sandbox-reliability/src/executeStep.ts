import { DeadLetterQueue } from "./dlq/deadLetterQueue.js";
import { executeWithRetry, type RetryOptions, type RetryPolicy } from "./retry/retry.js";

export type StepJob = {
  tenantId: string;
  workflowRunId: string;
  nodeId: string;
  payload: unknown;
};

export type StepOutcome<T> =
  | { ok: true; value: T; attempts: number }
  | { ok: false; error: string; attempts: number; deadLetterId: string };

/**
 * Runs one workflow step with retry.
 * If it still fails, the job is saved in the dead-letter queue.
 */
export async function runStepWithRecovery<T>(
  job: StepJob,
  fn: (attempt: number, payload: unknown) => Promise<T>,
  dlq: DeadLetterQueue,
  policy: Partial<RetryPolicy> = {},
  options: RetryOptions = {},
): Promise<StepOutcome<T>> {
  const result = await executeWithRetry((attempt) => fn(attempt, job.payload), policy, options);
  if (result.ok) return { ok: true, value: result.value, attempts: result.attempts };

  const letter = dlq.add({
    tenantId: job.tenantId,
    workflowRunId: job.workflowRunId,
    nodeId: job.nodeId,
    payload: job.payload,
    lastError: result.error,
    attempts: result.attempts,
  });
  return {
    ok: false,
    error: result.error,
    attempts: result.attempts,
    deadLetterId: letter.id,
  };
}
