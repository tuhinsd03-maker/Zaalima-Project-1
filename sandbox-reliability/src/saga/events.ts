/**
 * Shared workflow event shape for backend, Change Streams, and WebSocket.
 * Matches the team schema from Tuhin.
 */
export type WorkflowEventType =
  | "WORKFLOW_STARTED"
  | "WORKFLOW_COMPLETED"
  | "WORKFLOW_FAILED"
  | "STEP_STARTED"
  | "STEP_COMPLETED"
  | "STEP_FAILED"
  | "COMPENSATION_STARTED"
  | "COMPENSATION_COMPLETED"
  | "COMPENSATION_FAILED";

export type WorkflowEventStatus =
  | "PENDING"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "COMPENSATING"
  | "ROLLED_BACK";

export type WorkflowEvent = {
  eventId: string;
  tenantId: string;
  workflowId: string;
  executionId: string;
  eventType: WorkflowEventType;
  status: WorkflowEventStatus;
  timestamp: string;
  data: Record<string, unknown>;
};

export type EventMeta = {
  tenantId: string;
  workflowId: string;
  executionId: string;
};

let eventSeq = 0;

export function nextEventId(): string {
  eventSeq += 1;
  return `evt_${eventSeq}`;
}

export function resetEventIds(): void {
  eventSeq = 0;
}

export function createWorkflowEvent(
  meta: EventMeta,
  eventType: WorkflowEventType,
  status: WorkflowEventStatus,
  data: Record<string, unknown> = {},
  now: Date = new Date(),
  eventId: string = nextEventId(),
): WorkflowEvent {
  return {
    eventId,
    tenantId: meta.tenantId,
    workflowId: meta.workflowId,
    executionId: meta.executionId,
    eventType,
    status,
    timestamp: now.toISOString(),
    data,
  };
}
