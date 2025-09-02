# relay/Makefile
# A merged Makefile: keeps your targets, adds versioned builds, .env support, race/coverage, docker.

SHELL := /bin/bash
GO    ?= go
PKG     = ./cmd/relay
BIN     = bin/relay

# ------- Git/Build metadata -------
VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)
COMMIT  ?= $(shell git rev-parse --short HEAD 2>/dev/null || echo none)
DATE    ?= $(shell date -u +%Y-%m-%dT%H:%M:%SZ)

LDFLAGS ?= -s -w \
	-X main.version=$(VERSION) \
	-X main.commit=$(COMMIT) \
	-X main.date=$(DATE)

# ------- Runtime defaults (overridable) -------
GO_REGION               ?= global
GO_PORT                 ?= 9090
LOG_LEVEL               ?= info
ENABLE_HEDGING          ?= true
HEDGE_AFTER_MS          ?= 300
LEASE_TTL_SECONDS       ?= 180
HEARTBEAT_TTL_SECONDS   ?= 30
RELAY_PROVIDER_KEYS     ?=

# ------- Optional .env loading -------
ifneq (,$(wildcard ./.env))
include .env
# export all keys defined in .env
export $(shell sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' .env)
endif

.PHONY: run build build-static lint tidy test test-race cover vet fmt deps clean help docker-build docker-run

help:
	@echo "Targets:"
	@echo "  run            Run with env vars (.env supported)."
	@echo "  build          Build $(BIN) with version info."
	@echo "  build-static   CGO_DISABLED static build (distroless-friendly)."
	@echo "  tidy           go mod tidy"
	@echo "  deps           go mod download && verify"
	@echo "  test           Unit tests"
	@echo "  test-race      Unit tests with race detector"
	@echo "  cover          Coverage report -> coverage.out"
	@echo "  vet, fmt       go vet / go fmt"
	@echo "  lint           golangci-lint (if installed)"
	@echo "  docker-build   Build Docker image gpyou/relay:$(VERSION)"
	@echo "  docker-run     Run Docker image exposing $(GO_PORT)"
	@echo "Env overrides: GO_REGION, GO_PORT, ENABLE_HEDGING, HEDGE_AFTER_MS, RELAY_PROVIDER_KEYS, etc."

# --- Dev run (inherits .env + CLI overrides) ---
run:
	@echo "Running relay on :$(GO_PORT) [region=$(GO_REGION)]"
	GO_REGION=$(GO_REGION) \
	GO_PORT=$(GO_PORT) \
	LOG_LEVEL=$(LOG_LEVEL) \
	ENABLE_HEDGING=$(ENABLE_HEDGING) \
	HEDGE_AFTER_MS=$(HEDGE_AFTER_MS) \
	LEASE_TTL_SECONDS=$(LEASE_TTL_SECONDS) \
	HEARTBEAT_TTL_SECONDS=$(HEARTBEAT_TTL_SECONDS) \
	RELAY_PROVIDER_KEYS="$(RELAY_PROVIDER_KEYS)" \
	$(GO) run $(PKG)

# --- Builds ---
build:
	@mkdir -p bin
	$(GO) build -trimpath -ldflags '$(LDFLAGS)' -o $(BIN) $(PKG)

build-static:
	@mkdir -p bin
	CGO_ENABLED=0 $(GO) build -trimpath -ldflags '$(LDFLAGS)' -o $(BIN) $(PKG)

# --- Hygiene ---
tidy:
	$(GO) mod tidy

deps:
	$(GO) mod download
	$(GO) mod verify

fmt:
	$(GO) fmt ./...

vet:
	$(GO) vet ./...

lint:
	@if command -v golangci-lint >/dev/null 2>&1; then \
		golangci-lint run; \
	else \
		echo "(golangci-lint not installed — skipping)"; \
	fi

# --- Tests ---
test:
	$(GO) test ./...

test-race:
	$(GO) test -race ./...

cover:
	$(GO) test -coverprofile=coverage.out ./...
	@echo "Coverage written to coverage.out"

# --- Docker ---
docker-build:
	docker build -t gpyou/relay:$(VERSION) .

docker-run:
	docker run --rm -p $(GO_PORT):$(GO_PORT) \
		-e GO_REGION=$(GO_REGION) \
		-e GO_PORT=$(GO_PORT) \
		-e LOG_LEVEL=$(LOG_LEVEL) \
		-e ENABLE_HEDGING=$(ENABLE_HEDGING) \
		-e HEDGE_AFTER_MS=$(HEDGE_AFTER_MS) \
		-e LEASE_TTL_SECONDS=$(LEASE_TTL_SECONDS) \
		-e HEARTBEAT_TTL_SECONDS=$(HEARTBEAT_TTL_SECONDS) \
		-e RELAY_PROVIDER_KEYS="$(RELAY_PROVIDER_KEYS)" \
		gpyou/relay:$(VERSION)

clean:
	rm -rf bin coverage.out
