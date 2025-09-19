# syntax=docker/dockerfile:1

# --- Build stage ---
# Pin builder to bookworm to match runtime glibc
FROM rust:bookworm AS builder

# Build profile: release (default) or debug
ARG PROFILE=release

WORKDIR /app

# Install minimal build deps
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config ca-certificates && rm -rf /var/lib/apt/lists/*

# Ensure a toolchain that supports edition 2024 is available
RUN rustup toolchain install nightly --profile minimal && rustup default nightly

# Cache deps (build context is ./gateway)
COPY Cargo.toml Cargo.lock ./
COPY crates/api-gateway/Cargo.toml ./crates/api-gateway/Cargo.toml
# Pre-build dependencies for the chosen profile
RUN mkdir -p crates/api-gateway/src && \
    echo "fn main(){}" > crates/api-gateway/src/main.rs && \
    if [ "$PROFILE" = "release" ]; then \
      cargo +nightly build -p api-gateway --release || true; \
    else \
      cargo +nightly build -p api-gateway || true; \
    fi

# Build full workspace
COPY . ./
RUN if [ "$PROFILE" = "release" ]; then \
      cargo +nightly build -p api-gateway --release --bins && \
      cargo +nightly build -p epoch-aggregator --release --bins; \
    else \
      cargo +nightly build -p api-gateway --bins && \
      cargo +nightly build -p epoch-aggregator --bins; \
    fi

# --- Runtime stage ---
FROM debian:bookworm-slim AS runtime

# Match the profile used in the builder
ARG PROFILE=release

WORKDIR /app
RUN useradd -u 10001 -m appuser
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/target/${PROFILE}/api-gateway /usr/local/bin/api-gateway
COPY --from=builder /app/target/${PROFILE}/seed_dev /usr/local/bin/seed_dev
COPY --from=builder /app/target/${PROFILE}/seed_provider /usr/local/bin/seed_provider
COPY --from=builder /app/target/${PROFILE}/epoch-aggregator /usr/local/bin/epoch-aggregator

ENV RUST_LOG=info

EXPOSE 8080
USER appuser
ENTRYPOINT ["/usr/local/bin/api-gateway"]
