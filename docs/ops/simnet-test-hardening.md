# Simnet Test Hardening Tasks

Concrete follow-up work to tighten `scripts/simnet-test.sh` based on the latest dry run review.

## 1. Enforce meaningful chat completions
- Increase the non-streaming and streaming chat probes' `max_tokens` to a value that allows a full sentence (e.g., 32).
- Fail the test when `finish_reason` returns `"length"` or when the message content is blank/whitespace.
- Optionally assert on a stable substring in the output (e.g., by asking the model for a deterministic greeting) so regressions that emit garbage are caught.
- Update inline comments in the script to explain the stronger assertions.

**Acceptance criteria**
- Running the script against the current simnet stack still passes.
- Artificially truncating the gateway/vLLM response (e.g., by forcing `max_tokens=1`) causes the test to fail with a clear error message.

## 2. Parse streamed deltas for actual tokens
- Buffer the streamed `data:` lines into JSON objects and ensure at least one chunk contains a non-empty `delta.content`.
- Confirm that the final frame remains `[DONE]`; treat missing or malformed terminal frames as a failure.
- Add logging that surfaces the offending stream when the assertion fails.

**Acceptance criteria**
- Happy-path stream continues to pass with no additional noise in the logs.
- Injecting an empty stream (e.g., by patching the script to drop `delta.content`) fails the test.

## 3. Cover embeddings behavior explicitly
- Update the embeddings probe to assert on the exact status code / error payload when the model does not support embeddings.
- Add a fast path (guarded by an env var or flag) to run the embeddings check against a model that *does* support embeddings, verifying both success and failure modes.
- Document the new flag or model override in `README-dev.md` so local developers know how to exercise the coverage.

**Acceptance criteria**
- Default simnet run continues to pass and now confirms we receive the expected "unsupported" response shape.
- When pointing the stack at an embeddings-capable model, the test can be configured to require a successful vector response.

## 4. Broaden the load-test matrix
- Add at least one additional load scenario that exercises either streamed responses or a longer prompt/payload.
- Allow directing the load generator at a specific Relay provider (e.g., via `LT_URL` or a new flag) so we can isolate agents during triage.
- Ensure the success-rate threshold remains configurable per scenario.
- Capture the results for each scenario separately in the script output.

**Acceptance criteria**
- Default run executes the existing short-request burst plus the new scenario without timing out.
- Misconfiguring the provider URL or exceeding the error budget causes a clear failure that identifies which scenario tripped.
