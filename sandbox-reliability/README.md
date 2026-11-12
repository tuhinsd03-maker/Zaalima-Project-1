# zalima-main

Project 1: Distributed Workflow & Saga Orchestration Engine.
This folder holds the **Runtime Sandbox & Reliability** module.

## Scope
| Piece | Status |
|---|---|
| Isolated runtime sandbox (`isolated-vm`) | Day 1 done |
| Sandbox security tests + safe `log()` | Day 2 done |
| Configurable retry policies | Day 3 |
| Dead-letter queue (DLQ) | Day 4 |
| Failure-recovery tests and docs | Day 5 |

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

## Commands
```
npm install
npm test        # run tests
npm run demo    # see the sandbox in action
npm run typecheck
```
