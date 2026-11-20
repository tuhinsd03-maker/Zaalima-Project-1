# zalima-main

Project 1: Distributed Workflow & Saga Orchestration Engine.
This folder holds the **Runtime Sandbox & Reliability** module.

## Scope
| Piece | Status |
|---|---|
| Isolated runtime sandbox (`isolated-vm`) | Day 1 done |
| Sandbox security tests + safe `log()` | Day 2 done |
| Configurable retry policies | Day 3 done |
| Dead-letter queue (DLQ) | Day 4 done |
| Failure-recovery tests and docs | Day 5 done |
| Saga happy path (multi-step run) | Week 2 Day 1 done |
| Compensation actions | Week 2 Day 2 done |
| Failure + rollback | Week 2 Day 3 done |
| Events + DLQ link | Week 2 Day 4 done |
| Saga tests + docs | Week 2 Day 5 done |

## Why a sandbox
Users write their own transformation scripts inside workflow nodes.
Running them in the main Node process would let them read secrets,
crash the server, or loop forever. Each script runs in its own V8 isolate
with a time limit, a memory limit and an output limit, and has no access
to `process`, `require`, the file system or the network.

## Usage
```ts
import { runUserScript } from "./src/sandbox/runUserScript.js";

const r = await runUserScript("return { n: input.n * 2 };", { n: 21 });
// { ok: true, result: { n: 42 }, durationMs: ... }
```

## Why retry
A welcome-email API can fail for a few seconds and then recover.
`executeWithRetry` tries again only for transient errors (429, 5xx, network),
waiting longer each time (exponential backoff with jitter).
A 400 or 404 fails once, because repeating it will not help.

## Why a dead-letter queue
After the last retry, the failed job is saved with its payload, error, and attempt count.
It is not dropped. An admin can replay it or discard it.
Adding it records a `step.dead` event, which tells the saga to undo earlier steps.
The full behavior is written in `docs/failure-recovery.md`.

## Why a saga (Week 2)
A saga runs several steps in order, for example:
create account → send welcome email → assign department.
Day 1 covers the happy path and step status.
Day 2 adds a `compensate` (undo) for each step, run newest first:
remove department → cancel email → delete account.
Day 3 runs that undo automatically when a later step fails
(for example the assign-department webhook), and the saga status becomes `ROLLED_BACK`.
Day 4 emits the shared workflow events and writes a DLQ letter on failure.
Day 5 verifies success, rollback, and compensation-failure cases.
See `docs/saga-compensation.md`.

## Commands
```
npm install
npm test        # run tests
npm run demo    # see the sandbox in action
npm run typecheck
```
