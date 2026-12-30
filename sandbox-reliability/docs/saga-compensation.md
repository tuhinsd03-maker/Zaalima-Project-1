# Saga pattern and compensation

This note covers Week 2 of the Runtime Sandbox & Reliability module.

## What a saga does

A saga runs several steps in order. For employee onboarding:

1. Create employee account
2. Send welcome email
3. Assign department

If every step succeeds, the workflow status is `COMPLETED`.

If a later step fails, completed steps are undone newest first. That undo is called compensation.

## Compensation example

Assign department webhook fails after account and email already succeeded.

1. Cancel welcome email
2. Delete account

Final status: `ROLLED_BACK`.

## Shared workflow events

Events use the common team shape so backend, Change Streams, and WebSocket stay aligned:

- `eventId`, `tenantId`, `workflowId`, `executionId`
- `eventType`, `status`, `timestamp`, `data`

Event types emitted by this module:

- `WORKFLOW_STARTED` / `WORKFLOW_COMPLETED` / `WORKFLOW_FAILED`
- `STEP_STARTED` / `STEP_COMPLETED` / `STEP_FAILED`
- `COMPENSATION_STARTED` / `COMPENSATION_COMPLETED` / `COMPENSATION_FAILED`

Status values:

- `PENDING`, `RUNNING`, `COMPLETED`, `FAILED`, `COMPENSATING`, `ROLLED_BACK`

## Dead-letter queue link

When the saga ends as `FAILED` or `ROLLED_BACK`, `runOnboardingSagaWithDlq` stores a dead letter and records `step.dead`.

That letter keeps:

- tenant id
- execution id
- failed node id
- payload and compensated step ids
- last error

An admin can later review or replay it. The saga coordinator uses the same failure as the signal to compensate.

## Cases verified

| Case | Expected |
|---|---|
| All steps succeed | `COMPLETED`, no DLQ letter |
| Assign-department webhook fails | auto rollback, compensation events, DLQ letter |
| Email compensation webhook fails during rollback | `FAILED`, `COMPENSATION_FAILED` event, DLQ letter, account not deleted |

## How to run

```
npm test
npm run demo
```
