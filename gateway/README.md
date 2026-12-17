# GPYou inference gateway

[GPYou Network](../README.md) · [Send a request](../docs/inference.md#send-a-request) · [Evaluate a sales task](../docs/examples/merchant-follow-up.md)

The Rust gateway gives a browser or another application one place to request inference. Axum routes handle API access, SQLx stores project data in PostgreSQL and the gateway can ask the Go relay for a provider. Redis supports caching and routing preferences.

## Choose the right response

| Client need | Request | What to inspect |
| --- | --- | --- |
| Select a loaded model | [`GET /v1/models`](crates/api-gateway/src/routes/models.rs) | Concrete model IDs and the virtual `gpy/auto` option |
| Validate a complete answer | [`POST /v1/chat/completions`](crates/api-gateway/src/routes/chat.rs) with `stream: false` | `choices[0].message.content` and `finish_reason` |
| Render an answer progressively | Same endpoint with `stream: true` and a scheduled provider | Server-sent events with `delta.content`, followed by `[DONE]` |
| Reopen a conversation | [`GET /v1/chat/threads/{id}/messages`](crates/api-gateway/src/routes/chat_ui.rs) | Stored turns in chronological order |
| Track a request | [`GET /v1/jobs/{id}`](../docs/api/jobs.md) | Project-scoped status and timing |
| Review consumption | [`GET /v1/usage/daily?days=7`](crates/api-gateway/src/routes/usage.rs) | Receipt counts, token totals and price by day |

Send a project bearer key for chat, history, job status and usage. The [request type](crates/api-gateway/src/types/openai.rs) accepts a model ID and text messages with `role` and `content`. Send the context the model needs on every call. Saving and retrieving thread history are separate operations.

## How to interpret usage

The gateway can receive multiple provider attempts for one chat turn. The [partial unique index](migrations/0050_dispatch_hedging_contract.sql) allows at most one stored receipt per non-null hedge group. The daily query counts receipts. It cannot establish how many distinct users saw a complete answer or whether a suggestion helped them.

Read the [routing limits](../docs/inference.md#current-integration-limits) before using the simulation for latency or cost comparisons. See [queue operations](../docs/ops/llm-queue.md) for lease expiry and retry behavior.

## Model pricing

The `pricing_models` table stores rate changes over time. The [admin handler](crates/api-gateway/src/routes/admin.rs) lowercases the model ID and updates the rates when the model and effective time match an existing entry.

| column | type | notes |
| --- | --- | --- |
| `model` | text | model identifier (lowercase) |
| `usd_per_1k_prompt` | double precision | USD cost per 1k prompt tokens |
| `usd_per_1k_output` | double precision | USD cost per 1k output tokens |
| `wu_per_1k_prompt` | double precision | Workunit rate per 1k prompt tokens |
| `wu_per_1k_output` | double precision | Workunit rate per 1k output tokens |
| `effective_from` | timestamptz | row is active from this timestamp |

### Admin endpoint

`POST /v1/admin/pricing`

The pricing route normally requires both an admin session and a project bearer key. Browsers should include session cookies with `credentials: "include"`. The handler writes the row and attempts to clear its Redis cache entry. The following rates are illustrative.

```json
{
  "model": "example-model",
  "usd_per_1k_prompt": 0.001,
  "usd_per_1k_output": 0.002,
  "wu_per_1k_prompt": 0.5,
  "wu_per_1k_output": 0.5,
  "effective_from": "2024-01-01T00:00:00Z"
}
```

If `effective_from` is omitted, the current timestamp is used.
