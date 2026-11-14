export type DeadLetterStatus = "pending_review" | "replayed" | "discarded";

export type DeadLetter = {
  id: string;
  tenantId: string;
  workflowRunId: string;
  nodeId: string;
  payload: unknown;
  lastError: string;
  attempts: number;
  failedAt: string;
  status: DeadLetterStatus;
};

export type StepDeadEvent = {
  type: "step.dead";
  letter: DeadLetter;
};

export type NewDeadLetter = Omit<DeadLetter, "id" | "failedAt" | "status">;

/**
 * Holds jobs that failed after retry, or failed with a permanent error.
 * Adding a letter records a `step.dead` event so the saga can undo earlier steps.
 * This copy is in memory. MongoDB will store the same shape later.
 */
export class DeadLetterQueue {
  private items: DeadLetter[] = [];
  private seq = 0;
  readonly events: StepDeadEvent[] = [];

  add(input: NewDeadLetter, now: Date = new Date()): DeadLetter {
    const letter: DeadLetter = {
      ...input,
      id: `dlq_${++this.seq}`,
      failedAt: now.toISOString(),
      status: "pending_review",
    };
    this.items.push(letter);
    this.events.push({ type: "step.dead", letter });
    return letter;
  }

  list(tenantId?: string): DeadLetter[] {
    return this.items.filter((item) => !tenantId || item.tenantId === tenantId);
  }

  get(id: string): DeadLetter | undefined {
    return this.items.find((item) => item.id === id);
  }

  /** Marks the letter replayed and returns it so the same payload can run again. */
  takeForReplay(id: string): DeadLetter | undefined {
    const item = this.get(id);
    if (!item || item.status !== "pending_review") return undefined;
    item.status = "replayed";
    return item;
  }

  discard(id: string): DeadLetter | undefined {
    const item = this.get(id);
    if (!item || item.status !== "pending_review") return undefined;
    item.status = "discarded";
    return item;
  }
}
