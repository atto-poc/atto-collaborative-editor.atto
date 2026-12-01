# atto-collaborative-editor.atto

Multi-user document editing with replicated operations, cursors, selections, undo and offline reconciliation.

## Proof of concept

Edit the same document in two browsers during a disconnect and verify convergence.

## Status

This repository currently documents the proposed scope.

<!-- atto-poc-roadmap-v1 -->
## Implementation roadmap

Proposed work, not verified functionality. Preserve existing evidence and holds.

**First executable demo:** Edit from offline clients then merge and compare documents.

### Architecture
- document model
- operation log
- CRDT adapter
- presence actor

Use typed operations, explicit state ownership, bounded queues and replaceable I/O adapters.

### Milestones
1. Define state, operations, errors, package entry point and deterministic reference fixture.
2. Implement the components above and compare the demo against the reference.
3. Add applicable concurrency, cancellation, backpressure, resource bounds and negative tests.
4. Add applicable persistence and networking; exercise interruption, duplication and recovery.
5. Check domain invariants through property tests and bounded model checking or SMT where appropriate; record assumptions and counterexamples.
6. Qualify real guest execution and benchmark throughput, p50/p95/p99 latency, peak memory and allocations on pinned workloads.

### Acceptance
- Convergence under eventual delivery; undo semantics documented.
- Distinguish planned, implemented, executed, host-only, unsupported and NOT_EXECUTED; zero-step CI is not evidence.
- Test applicable Java, Rust, LLVM, Forge, Cranelift, .NET, WASM and JS independently. AOT/zero guest GC are targets where supported; pin source/compiler SHAs and runner receipts.
- Keep reproducible fixtures and report compiler/runtime/library gaps upstream.

Layout: `src/` domain/adapters, `tests/` fixtures, `formal/` models, `bench/` workloads, `docs/` evidence. See [spec](https://github.com/atto-lang/atto-spec) and [POC conformance](https://github.com/atto-poc/atto-poc-conformance).
<!-- /atto-poc-roadmap-v1 -->

<!-- atto-poc-implementation-v2 -->
## Detailed implementation design (proposed)

**Components:** Document replica, operation log, presence actor, sync adapter. Explicit ownership, typed interfaces and bounded queues.

### Algorithm and implementation order
Implement sequence CRDT or operational transformation after documenting chosen semantics; stable op IDs, deterministic tie-break and explicit causal buffering; isolate presence from durable document.

### Executable acceptance workload
Two clients edit offline, reconnect with reordered duplicate operations, compare visible text; test Unicode and concurrent delete.

### Formal obligations
Convergence and idempotence under stated delivery assumptions; no lost accepted operations except defined conflict semantics. Document bounds, assumptions and counterexamples.

### Benchmark
Operations/sec, convergence delay, metadata overhead. Pin source/compiler SHAs, workload and executed runner; measure allocations and peak memory.

### Delivery gates
1. Deterministic Atto fixture and negative tests.
2. Actual guest integration and bounded-resource/failure tests.
3. Formal checks and applicable backend parity; report unsupported and NOT_EXECUTED explicitly. AOT and zero-guest-GC require measured evidence.
<!-- /atto-poc-implementation-v2 -->
