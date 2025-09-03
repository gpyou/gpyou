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
DC_ARGS := --env-file $(SIMNET_ENV) --profile $(SIMNET_PROFILE) -f docker-compose.simnet.yml

.PHONY: simnet-up simnet-down simnet-logs simnet-ps simnet-reup \
        simnet-up-mock simnet-up-vllm simnet-up-gguf health

simnet-up:
	$(DC) $(DC_ARGS) up --build -d

simnet-down:
	$(DC) $(DC_ARGS) down -v

simnet-logs:
	$(DC) $(DC_ARGS) logs -f --tail=200

simnet-ps:
	$(DC) $(DC_ARGS) ps

# Tear down + bring back up with current profile/flags
simnet-reup: simnet-down simnet-up

# Convenience wrappers
simnet-up-mock:
	$(MAKE) simnet-up USE_MOCK_LLM=1 USE_GGUF=0
simnet-up-vllm:
	$(MAKE) simnet-up USE_MOCK_LLM=0 USE_GGUF=0
simnet-up-gguf:
	$(MAKE) simnet-up USE_MOCK_LLM=0 USE_GGUF=1

# Quick local health checks
health:
	@echo "Profile: $(SIMNET_PROFILE) | LLM_BASE_URL=$(LLM_BASE_URL)"
	@echo "Gateway /health:"
	@curl -fsS http://127.0.0.1:8787/health || true
	@echo "\nGateway /v1/models:"
	@curl -fsS http://127.0.0.1:8787/v1/models || true
