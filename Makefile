# ===== Makefile (simnet) =====
SIMNET_ENV ?= .env.simnet

# Decide which LLM to use based on flags:
# - USE_GGUF=1 → llama.cpp GGUF profile (GPU if available)
# - else       → vLLM profile (GPU)
USE_GGUF ?= 0
USE_GGUF_CPU ?= 0

PROJECT_NAME := gpyou-simnet
DC      := docker compose
# Base args (no profile) — used for teardown so we remove networks created
# by any profile. Use DC_UP_ARGS when bringing services up so the desired
# profile is applied.
DC_ARGS := --env-file $(SIMNET_ENV) -f docker-compose.simnet.yml -p $(PROJECT_NAME)

.PHONY: simnet-up simnet-down simnet-logs simnet-ps simnet-reup \
        simnet-up-vllm simnet-up-gguf simnet-test simnet-test-down health \
        smoke load studio-smoke \
        simnet-seed run-epoch simnet-epoch-test

# Keep simnet-down output clean; suppress command echos
.SILENT: simnet-down

# Load the simnet env file (if present) before running target guards.
-include $(SIMNET_ENV)
ifneq ($(wildcard $(SIMNET_ENV)),)
SIMNET_ENV_VARS := $(shell sed -n 's/^\s*\([A-Za-z_][A-Za-z0-9_]*\)\s*=.*/\1/p' $(SIMNET_ENV))
export $(SIMNET_ENV_VARS)
endif

SIMNET_PROFILE := $(if $(filter 1,$(USE_GGUF)),gguf,$(if $(filter 1,$(USE_GGUF_CPU)),gguf-cpu,gpu))
LLM_BASE_URL := $(if $(filter 1,$(USE_GGUF)),http://llama-cpp:8000/v1,$(if $(filter 1,$(USE_GGUF_CPU)),http://llama-cpp-cpu:8000/v1,http://vllm:8000/v1))

# Optional extra profiles (e.g., SIMNET_STUDIO=1 to include comfyui)
EXTRA_PROFILES := $(if $(filter 1,$(SIMNET_STUDIO)),--profile studio,)

# Export so every recipe gets it (ps/logs/up/down). This prevents the "LLM_BASE_URL not set" warnings
# when you run these targets through make.
export LLM_BASE_URL

DC_UP_ARGS := --env-file $(SIMNET_ENV) --profile $(SIMNET_PROFILE) $(EXTRA_PROFILES) -f docker-compose.simnet.yml -p $(PROJECT_NAME)

simnet-up:
	@if [ "$(SIMNET_PROFILE)" = "gguf" ] || [ "$(SIMNET_PROFILE)" = "gguf-cpu" ]; then \
	  if [ -z "$(LLAMA_MODEL_PATH)" ]; then \
	    echo "LLAMA_MODEL_PATH is not set. Update $(SIMNET_ENV) (see .env.simnet.example)."; \
	    exit 1; \
	  fi; \
	  case "$(LLAMA_MODEL_PATH)" in \
	    /models/*) ;; \
	    *) \
	      echo "LLAMA_MODEL_PATH must point to the in-container /models/ path (current: $(LLAMA_MODEL_PATH))."; \
	      echo "Update $(SIMNET_ENV) to match the mounted GGUF directory (see .env.simnet.example)."; \
	      exit 1; \
	      ;; \
	  esac; \
	fi
	@# If the selected profile is the GPU vllm profile, ensure an NVIDIA
	@# GPU/runtime is present. Avoid starting the simnet stack and then
	@# waiting for long healthcheck timeouts on systems without GPUs.
	@if [ "$(SIMNET_PROFILE)" = "gpu" ]; then \
	  if command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi >/dev/null 2>&1; then \
	    echo "NVIDIA GPU detected — starting GPU vllm profile"; \
	    $(DC) $(DC_UP_ARGS) up --build -d; \
	  elif docker info 2>/dev/null | tr '\\n' ' ' | grep -qi nvidia; then \
	    echo "NVIDIA runtime token found in 'docker info' — starting GPU vllm profile"; \
	    $(DC) $(DC_UP_ARGS) up --build -d; \
          else \
            echo "No NVIDIA GPU/runtime detected. Falling back to CPU GGUF profile (llama.cpp)."; \
            $(MAKE) simnet-up USE_GGUF=0 USE_GGUF_CPU=1; \
            exit $$?; \
          fi; \
        else \
          $(DC) $(DC_UP_ARGS) up --build -d; \
        fi

simnet-down:
	@set -e; \
	NET_NAME=$(PROJECT_NAME)_simnet; \
	PROJ=$(PROJECT_NAME); \
	ORPH=$$(docker ps -aq --filter network=$$NET_NAME); \
	KILL=""; \
	for cid in $$ORPH; do \
	  lbl=$$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' $$cid 2>/dev/null || true); \
	  if [ "$$lbl" != "$$PROJ" ] && [ -n "$$cid" ]; then KILL="$$KILL $$cid"; fi; \
	done; \
	if [ -n "$$KILL" ]; then \
	  CNT=$$(echo $$KILL | wc -w | tr -d ' '); \
	  echo "Preflight: removing $$CNT non-compose container(s) from $$NET_NAME"; \
	  docker rm -f $$KILL >/dev/null 2>&1 || true; \
	fi
	@$(DC) $(DC_ARGS) down -v --remove-orphans || true
	@set -e; \
	NET_NAME=$(PROJECT_NAME)_simnet; \
	for i in 1 2 3 4 5 6 7 8; do \
	  if docker network inspect $$NET_NAME >/dev/null 2>&1; then \
	    CONN=$$(docker network inspect $$NET_NAME -f '{{range $$id, $$c := .Containers}}{{$$id}} {{end}}'); \
	    if [ -n "$$CONN" ]; then \
	      CCNT=$$(echo $$CONN | wc -w | tr -d ' '); \
	      echo "Disconnecting $$CCNT container(s) from $$NET_NAME"; \
	      for cid in $$CONN; do docker network disconnect -f $$NET_NAME $$cid || true; done; \
	    fi; \
	    if docker network rm $$NET_NAME >/dev/null 2>&1; then \
	      echo "Network $$NET_NAME removed"; break; \
	    else \
	      sleep 1; \
	    fi; \
	  else \
	    break; \
	  fi; \
	done
	@# Post-check: handle lingering VLLM GPU processes
	@if command -v nvidia-smi >/dev/null 2>&1; then \
	  PIDS=$$(nvidia-smi --query-compute-apps=pid,process_name --format=csv,noheader 2>/dev/null | awk -F, '/VLLM::EngineCore/ {gsub(/ /, "", $$1); print $$1}'); \
	  if [ -n "$$PIDS" ]; then \
	    HKILL=0; CKILL=0; HOST_PIDS=""; \
	    for pid in $$PIDS; do \
	      CID=$$(grep -Eo '[0-9a-f]{64}' /proc/$$pid/cgroup 2>/dev/null | head -n1 || true); \
	      if [ -n "$$CID" ] && docker ps -aq --no-trunc | grep -q $$CID; then \
	        docker rm -f $$CID >/dev/null 2>&1 || true; \
	        CKILL=$$((CKILL+1)); \
	      else \
	        HOST_PIDS="$$HOST_PIDS $$pid"; \
	      fi; \
	    done; \
	    if [ $$CKILL -gt 0 ]; then echo "Cleaned $$CKILL VLLM container process(es)"; fi; \
	    if [ -n "$$HOST_PIDS" ]; then \
	      HNUM=$$(echo $$HOST_PIDS | wc -w | tr -d ' '); \
	      if [ "$(KILL_VLLM_HOST)" = "1" ]; then \
	        kill -9 $$HOST_PIDS >/dev/null 2>&1 || true; \
	        echo "Terminated $$HNUM host VLLM process(es)"; \
	      else \
	        echo "Warning: $$HNUM host VLLM process(es) still using GPU (set KILL_VLLM_HOST=1 to kill)"; \
	      fi; \
	    fi; \
	  fi; \
	fi

simnet-logs:
	$(DC) $(DC_UP_ARGS) logs -f --tail=200

simnet-ps:
	$(DC) $(DC_UP_ARGS) ps

# Tear down + bring back up with current profile/flags
simnet-reup: simnet-down simnet-up

# Run smoke tests against the simnet stack
simnet-test: simnet-up
	./scripts/simnet-test.sh

simnet-test-down:
	$(MAKE) simnet-test
	$(MAKE) simnet-down

# Quick smoke test (skips load test)
.PHONY: smoke
smoke: simnet-up
	SIMNET_SKIP_LOAD=1 ./scripts/simnet-test.sh

# Load tests only (skip smoke checks)
.PHONY: load
load: simnet-up
	SIMNET_SKIP_SMOKE=1 ./scripts/simnet-test.sh

# Studio smoke only (simple image.generate)
.PHONY: studio-smoke
studio-smoke: simnet-up
	./scripts/smoke/studio_smoke.sh

# Convenience wrappers
simnet-up-vllm:
	@echo "Checking for NVIDIA GPU / runtime..."
	@# Prefer detecting an actual NVIDIA GPU via nvidia-smi if available.
	@# Fall back to checking docker info for an 'nvidia' runtime token.
	@if command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi >/dev/null 2>&1; then \
		echo "NVIDIA GPU detected (nvidia-smi) — starting GPU vllm profile"; \
		$(MAKE) simnet-up USE_GGUF=0; \
	elif docker info 2>/dev/null | tr '\\n' ' ' | grep -qi nvidia; then \
		echo "NVIDIA runtime token found in 'docker info' — starting GPU vllm profile"; \
		$(MAKE) simnet-up USE_GGUF=0; \
	else \
		echo "NVIDIA runtime / GPU not found — cannot start vllm profile"; \
		exit 1; \
	fi
simnet-up-gguf:
	$(MAKE) simnet-up USE_GGUF=1

simnet-up-gguf-cpu:
	$(MAKE) simnet-up USE_GGUF_CPU=1

# Quick local health checks
health:
	@echo "Profile: $(SIMNET_PROFILE) | LLM_BASE_URL=$(LLM_BASE_URL)"
	@echo "Gateway /health:"
	@curl -fsS http://127.0.0.1:8787/health || true
	@echo "\nGateway /v1/models:"
	@curl -fsS http://127.0.0.1:8787/v1/models || true

# ---- Seeding: create admin session, credit balance, set provider wallets, run sample jobs ----
simnet-seed: simnet-up
	@echo "Seeding simnet: admin, credits, provider wallets, sample jobs"
	@bash scripts/simnet-seed.sh

# ---- Run epoch aggregator once (previous week by default) ----
run-epoch:
	@echo "Running epoch-aggregator (artifacts in gateway/crates/epoch-aggregator/artifacts)"
	$(DC) $(DC_UP_ARGS) exec weekly-runner sh -lc 'epoch-aggregator --out /artifacts $${EPOCH_WEEK:+--epoch-week $$EPOCH_WEEK} $${START:+--start $$START} $${END:+--end $$END} --with-proofs'

simnet-epoch-test:
	@bash scripts/simnet-epoch-test.sh
