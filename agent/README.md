# gpyou-agent

Small agent that emits periodic heartbeats to a relay service. It is written in Rust and
uses `reqwest` and `tokio` under the hood.

## Building

```sh
cargo build
```

The resulting binary will be placed in `target/debug/gpyou-agent`. For release builds run
`cargo build --release`.

## Configuration

Configuration is provided through environment variables. The agent can also read a file
of `KEY=VALUE` pairs and load them into the environment with the `--config` flag.

Required variables:

| Variable | Description |
|---|---|
| `RELAY_BASE` | Base URL of the relay service. |
| `PROVIDER_ID` | Unique identifier for the provider. |
| `PROVIDER_URL` | Base URL of the provider API, e.g. `http://127.0.0.1:8000/v1`. |
| `REGION` | Region where the provider runs. |
| `MODELS` | Comma-separated list of model names served by the provider. |
| `GPU_NAMES` | Comma-separated list of GPU names. `GPU_NAME` is also supported for single GPU setups. |
| `GPU_VRAM_GB` | Comma-separated GPU memory in gigabytes matching `GPU_NAMES`, or a single value. |
| `PERF_NORM` | Normalized performance score for the hardware. If omitted, you may send `perf_tps` in heartbeats and Relay will derive a normalized score. |
| `MAX_CONCURRENCY` | Maximum number of concurrent jobs. |
| `HEARTBEAT_MS` | Interval in milliseconds between heartbeat requests. |

`GPU_NAME` with a single `GPU_VRAM_GB` value is still accepted for backward compatibility.

Optional:

| Variable | Description |
|---|---|
| `PROVIDER_KEY` | Auth key sent with heartbeat requests. Also used for WS auth to Relay. |
| `RUST_LOG` | Standard `tracing` filter for log verbosity. |
| `GATEWAY_BASE` | Base URL of the control-plane gateway (for Studio leases). |
| `COMFY_DIRECT_URL` | If set, submit Studio graphs to this ComfyUI URL (POST /prompt). |
| `VLLM_BASE_URL` | vLLM HTTP base for health checks and OpenAI-compatible calling (e.g., http://127.0.0.1:8001/v1). |
| `PROGRESS_INTERVAL_MS` | Min interval between Studio progress posts (default 2000). |
| `PREVIEW_TARGET_URL` | Optional signed URL/template for previews (not required; defaults to data: URL). |
| `VLLM_CMD` | Optional command to spawn a local vLLM process; agent restarts on exit. |
| `PER_JOB_VRAM_GB` | Estimated VRAM usage per running job (GB). Default 8.0. Used for dynamic available_vram_gb in relay heartbeat. |

## Usage

Create an environment file `config.env`:

```env
RELAY_BASE=https://relay.example.com
PROVIDER_ID=example-provider
PROVIDER_URL=http://127.0.0.1:8000/v1
REGION=us-east
MODELS=gpt-4,gpt-3.5
GPU_NAMES=NVIDIA A100,NVIDIA H100
GPU_VRAM_GB=40,80
PERF_NORM=1.0
MAX_CONCURRENCY=4
HEARTBEAT_MS=1000
```

Run the agent using the config file:

```sh
cargo run -- --config config.env
```

Environment variables can also be supplied directly:

```sh
RELAY_BASE=... PROVIDER_ID=... PROVIDER_URL=... REGION=... MODELS=... \
GPU_NAMES=... GPU_VRAM_GB=... PERF_NORM=1.0 MAX_CONCURRENCY=4 HEARTBEAT_MS=1000 \
GATEWAY_BASE=http://127.0.0.1:8787 VLLM_BASE_URL=http://127.0.0.1:8001/v1 \
COMFY_DIRECT_URL=http://127.0.0.1:8188 PROGRESS_INTERVAL_MS=2000 \
cargo run
```

The heartbeat interval can be overridden on the command line:

```sh
cargo run -- --config config.env --heartbeat-ms 5000
```

## Provider ↔ Relay WS channel

When reachable, the agent establishes a persistent WebSocket to the Relay at `/v1/provider/ws`, advertising this capability in its heartbeat. Relay pushes job assignment events instantly over this channel. The agent also sends periodic lease keepalive messages over WS while processing a job to prevent premature lease expiration. If the WS channel is unavailable (e.g., blocked by NAT), the agent falls back to polling `/v1/jobs/claim`.

## Development tips

- Format code with `cargo fmt`.
- Run lints with `cargo clippy -- -D warnings`.
- Run tests with `cargo test`.
