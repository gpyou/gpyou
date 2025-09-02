# syntax=docker/dockerfile:1

# --- Build stage ---
FROM rust:latest AS builder

WORKDIR /app

# Install minimal build deps
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config ca-certificates && rm -rf /var/lib/apt/lists/*

# Ensure a toolchain that supports edition 2024 is available
RUN rustup toolchain install nightly --profile minimal && rustup default nightly

# Cache deps (build context is ./gateway)
COPY Cargo.toml Cargo.lock ./
COPY crates/api-gateway/Cargo.toml ./crates/api-gateway/Cargo.toml
RUN mkdir -p crates/api-gateway/src && \
    echo "fn main(){}" > crates/api-gateway/src/main.rs && \
    cargo +nightly build -p api-gateway --release || true

# Build full workspace
COPY . ./
RUN cargo +nightly build -p api-gateway --release --bins

# --- Runtime stage ---
FROM debian:bookworm-slim AS runtime

WORKDIR /app
RUN useradd -u 10001 -m appuser
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/target/release/api-gateway /usr/local/bin/api-gateway
COPY --from=builder /app/target/release/seed_dev /usr/local/bin/seed_dev
COPY --from=builder /app/target/release/seed_provider /usr/local/bin/seed_provider

ENV RUST_LOG=info

EXPOSE 8080
USER appuser
ENTRYPOINT ["/usr/local/bin/api-gateway"]
