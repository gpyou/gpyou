# GPYou Network

**Run a language model on one machine. Use it from a browser on another.**

GPYou connects applications to spare GPU capacity through an OpenAI-compatible chat API. An app sends a conversation and a model ID. GPYou selects a provider, streams the reply and tracks usage.

Todd Van Cleave built this AI inference prototype and tested it from a remote browser with a language model running on his own GPU.

[Trace a request](docs/inference.md) · [Try a sales workflow](docs/examples/merchant-follow-up.md) · [Run locally](DEVELOPMENT.md)

## From chat to a sales tool

A restaurant owner asks for a call about a spring offer. A later note says “Service starts at noon. Email the details instead.” A rep about to dial needs the latest preference and a way to verify it.

The [merchant follow-up example](docs/examples/merchant-follow-up.md) uses the same inference API to return **an action and a source**. For this account, the expected result is `EMAIL`, note 2. The rep could open the note and make the decision.

In this proposed workflow, a keyword rule gets **5 of 6 synthetic cases** right. It misreads “Please call after lunch. I rarely check email.” Run the same cases against a model to see whether it does better. The [pilot design and SQL example](docs/examples/merchant-follow-up.md#check-the-denominator) show how to measure two-way contact without double-counting merchants.

## How GPYou routes inference

The [local simulation](docker-compose.simnet.yml) runs two provider agents against one model server. That makes it possible to study provider selection on a single machine.

How long should a user wait for a slow provider? GPYou can give the first provider a head start and try a backup if the response stalls. Starting the second request later can save GPU time on prompts the first provider handles quickly. The [scheduler tests](relay/internal/scheduler/scheduler_test.go) and [mock streaming scenarios](gateway/crates/api-gateway/tests/hedge_stream_test.rs) show the tradeoff.

| What happens | Where to look |
| --- | --- |
| The browser saves a message, sends the conversation and displays incoming text. | [Next.js and TypeScript chat](website/app/chat/page.tsx) · [Thread storage](gateway/crates/api-gateway/src/routes/chat_ui.rs) |
| The gateway authenticates the project and chooses a direct or scheduled request. | [Rust and Axum chat handler](gateway/crates/api-gateway/src/routes/chat.rs) |
| The relay checks capacity and ranks providers using model cache, latency and price. | [Go registry](relay/internal/registry/registry.go) · [Scheduler](relay/internal/scheduler/scheduler.go) |
| The selected agent forwards the request to a model server such as vLLM. | [Rust inference proxy](agent/src/llm/mod.rs) |
| The gateway records usage and exposes project totals. | [Usage receipts](gateway/crates/api-gateway/src/receipts.rs) · [Daily SQL query](gateway/crates/api-gateway/src/routes/usage.rs) |

## Try it without a GPU

Run the stream parser tests from the repository root with Python 3.9 or newer. They need no packages or API key.

```bash
python3 -m unittest discover -s tests/simnet -p 'test_parse_chat_stream.py' -v
```

Expect four passing tests. One reconstructs `hello world` and its stop reason. Three reject broken streams with invalid JSON, blank content or a missing final `[DONE]` marker. The tests use synthetic streams.

For a live request, start the [development stack](DEVELOPMENT.md) and [call the gateway](docs/inference.md#send-a-request). Use synthetic data. The prototype stores conversation content and can forward it to a provider.

## More of the network

- [Web app](website/README.md) and [gateway](gateway/README.md) cover chat, the API playground, Studio and pricing.
- [Provider agent](agent/README.md), [relay](relay/README.md) and [job status](docs/api/jobs.md) describe how work moves through the network.
- [Provider registration](docs/onchain/registry.md) and [GPY payouts](docs/onchain/merkle-payouts.md) cover the experimental settlement layer.
