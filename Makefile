# ===== Makefile (simnet) =====
SIMNET_ENV ?= .env.simnet

# Decide which LLM to use based on flags:
# - USE_MOCK_LLM=1 → mock profile (CPU)
# - USE_GGUF=1     → llama.cpp GGUF profile (GPU if available)
# - else           → vLLM profile (GPU)
USE_MOCK_LLM ?= 0
USE_GGUF ?= 0

SIMNET_PROFILE := $(if $(filter 1,$(USE_MOCK_LLM)),mock,$(if $(filter 1,$(USE_GGUF)),gguf,gpu))
LLM_BASE_URL := $(if $(filter 1,$(USE_MOCK_LLM)),http://mock-vllm:8000/v1,$(if $(filter 1,$(USE_GGUF)),http://llama-cpp:8000/v1,http://vllm:8000/v1))

# Export so every recipe gets it (ps/logs/up/down). This prevents the "LLM_BASE_URL not set" warnings
# when you run these targets through make.
export LLM_BASE_URL

DC      := docker compose
# Base args (no profile) — used for teardown so we remove networks created
# by any profile. Use DC_UP_ARGS when bringing services up so the desired
# profile is applied.
DC_ARGS := --env-file $(SIMNET_ENV) -f docker-compose.simnet.yml
DC_UP_ARGS := --env-file $(SIMNET_ENV) --profile $(SIMNET_PROFILE) -f docker-compose.simnet.yml
PROJECT_NAME := gpyou-simnet

.PHONY: simnet-up simnet-down simnet-logs simnet-ps simnet-reup \
        simnet-up-mock simnet-up-vllm simnet-up-gguf health

simnet-up:
	$(DC) $(DC_UP_ARGS) up --build -d

simnet-down:
	# Bring down everything across profiles and remove orphans/volumes
	$(DC) $(DC_ARGS) down -v --remove-orphans || true
	# Compose sometimes leaves the project network if stray containers are still attached.
	# Proactively disconnect any stragglers and remove the network.
	@set -e; \
	NET_NAME=$(PROJECT_NAME)_simnet; \
	# Remove any orphan containers still attached to the network
	ORPHANS=$$(docker ps -aq --filter network=$$NET_NAME); \
	if [ -n "$$ORPHANS" ]; then \
	  echo "Removing orphan containers on network $$NET_NAME: $$ORPHANS"; \
	  docker rm -f $$ORPHANS || true; \
	fi; \
	# If the network still exists, force-disconnect any remaining endpoints and remove it
	if docker network inspect $$NET_NAME >/dev/null 2>&1; then \
	  CONN=$$(docker network inspect $$NET_NAME -f '{{range $k, $_ := .Containers}}{{$k}} {{end}}'); \
	  if [ -n "$$CONN" ]; then \
	    echo "Disconnecting containers from $$NET_NAME: $$CONN"; \
	    for cid in $$CONN; do docker network disconnect -f $$NET_NAME $$cid || true; done; \
	  fi; \
	  echo "Removing network $$NET_NAME"; \
	  docker network rm $$NET_NAME || true; \
	fi

simnet-logs:
	$(DC) $(DC_UP_ARGS) logs -f --tail=200

simnet-ps:
	$(DC) $(DC_UP_ARGS) ps

# Tear down + bring back up with current profile/flags
simnet-reup: simnet-down simnet-up

# Convenience wrappers
simnet-up-mock:
	$(MAKE) simnet-up USE_MOCK_LLM=1 USE_GGUF=0
simnet-up-vllm:
	@echo "Checking for NVIDIA GPU / runtime..."
	@# Prefer detecting an actual NVIDIA GPU via nvidia-smi if available. Fall back
	@# to checking docker info for an 'nvidia' runtime token. If neither check
	@# succeeds we fall back to the mock vllm so the command is usable on CI and
	@# developer machines without NVIDIA drivers.
	@if command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi >/dev/null 2>&1; then \
		echo "NVIDIA GPU detected (nvidia-smi) — starting GPU vllm profile"; \
		$(MAKE) simnet-up USE_MOCK_LLM=0 USE_GGUF=0; \
	elif docker info 2>/dev/null | tr '\\n' ' ' | grep -qi nvidia; then \
		echo "NVIDIA runtime token found in 'docker info' — starting GPU vllm profile"; \
		$(MAKE) simnet-up USE_MOCK_LLM=0 USE_GGUF=0; \
	else \
		echo "NVIDIA runtime / GPU not found — falling back to mock vllm (CPU)"; \
		$(MAKE) simnet-up USE_MOCK_LLM=1 USE_GGUF=0; \
	fi
simnet-up-gguf:
	$(MAKE) simnet-up USE_MOCK_LLM=0 USE_GGUF=1

# Quick local health checks
health:
	@echo "Profile: $(SIMNET_PROFILE) | LLM_BASE_URL=$(LLM_BASE_URL)"
	@echo "Gateway /health:"
	@curl -fsS http://127.0.0.1:8787/health || true
	@echo "\nGateway /v1/models:"
	@curl -fsS http://127.0.0.1:8787/v1/models || true
