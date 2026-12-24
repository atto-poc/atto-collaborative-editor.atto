# Verification harness

`harness/` is a zero-dependency Rust crate that runs the repository's
verification suite with a single command:

```bash
cargo test --manifest-path harness/Cargo.toml
```

It has no external crates on purpose: the suite must stay fast and hermetic,
so the TOML parser, process handling, and result comparison are all
hand-rolled in `harness/src/`.

## The arms

Each arm is an independent `#[test]` in `harness/tests/verification.rs`.
Arms that depend on an optional external program (or on content this
repository has not pinned yet) report a **skip** (not a failure) when the
program or input is absent, so the suite is green on a bare toolchain and
complete in CI.

1. **Manifest validation** (`harness/src/manifest.rs`) — parses
   `.atto.pkg.toml` with a minimal TOML subset parser and asserts the
   invariants every POC guest must hold: `schema_version = "1"`, the project
   name, `source.roots` containing `tests`, an `entrypoints.main` that exists
   on disk, and `build.library_profile`.

2. **Node models** (`harness/src/models.rs`) — executes bounded-model and
   reference scripts under `formal/` and `reference/` with `node`. This
   repository pins none yet, so the arm skips until model files are added.

3. **Symbolic proof** (`harness/src/proofs.rs`) — runs a pinned `.smt2`
   proof through `z3` and compares the per-query results against the pinned
   expectation. Skipped until a proof is added.

4. **Pinned Java guest** (`harness/src/guest.rs`) — drives the real Atto
   guest through `dev.oreslang.launcher.OresMain` from the backend commit
   `473606254a04518d94efcd1714814ce359619743`. Skipped unless both
   environment variables are set:
   - `ATTO_COMPILER_CLASSES` — absolute path to the backend's `target/classes`
   - `ATTO_CLASSPATH_FILE` — path to the Maven `dependency:build-classpath`
     output file
   - optionally `ATTO_JAVA` — the `java` binary to use (default: `java`)

   When enabled, the arm runs `OresMain --check` on the repository, executes
   the manifest entrypoint expecting exactly `PASS hello`, and executes every
   scenario under `tests/scenarios/` against its pinned stdout line.

## Atto scenarios

`tests/scenarios/hello.atto` is a standalone Atto guest that prints
`PASS hello`; it is the manifest entrypoint and is executed directly by the
guest arm via `OresMain tests/scenarios/hello.atto`.

## Relationship to CI

`verification-harness.yml` runs the full suite (with node, z3, and the
pinned Java backend installed) on every push and pull request, using the
same `COMPILER_SHA` as the local guest arm.