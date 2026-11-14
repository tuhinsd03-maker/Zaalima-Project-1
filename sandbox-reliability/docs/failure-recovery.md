# Failure recovery

This note covers the Runtime Sandbox & Reliability module.

## What can fail

1. A user transformation script loops, uses too much memory, or returns a huge result.
   The sandbox stops it and returns an error. The server keeps running.
2. An external step fails for a short time (HTTP 408, 429, 500, 502, 503, 504, or a network error).
3. An external step fails for a permanent reason (HTTP 400 or 404).

## What the module does

| Failure | Action |
|---|---|
| Script timeout, memory limit, or blocked API | Return the error. Do not retry the script. |
| Transient API or network error | Retry with exponential backoff and jitter, up to `maxAttempts`. |
| Permanent HTTP error | Do not retry. |
| Retries used up, or a permanent error | Save the job in the dead-letter queue and record a `step.dead` event. |

The `step.dead` event is the signal for the saga coordinator. The saga uses it to undo earlier steps, such as deleting an account that was created before the welcome email failed.

## What is stored on a dead letter

- tenant id
- workflow run id
- node id
- payload
- last error
- attempt count
- time of failure
- status: `pending_review`, `replayed`, or `discarded`

Each tenant only sees its own letters.

## Replay

1. An admin fixes the outside problem (the email API is back, or the payload is corrected).
2. `takeForReplay(id)` marks the letter `replayed` and returns the payload.
3. The same step is run again through `runStepWithRecovery`.
4. A discarded letter cannot be replayed.

## Example

Welcome email returns 503, then 503, then 200.

- Attempts: 3
- Result: success
- Dead-letter queue: empty

Welcome email returns 500 on every attempt, with `maxAttempts = 3`.

- Attempts: 3
- Result: dead letter
- Event: `step.dead`
- Saga: undo the account created in the previous step

Welcome email returns 400.

- Attempts: 1
- Result: dead letter
- No retry, because a 400 will not succeed if it is sent again
