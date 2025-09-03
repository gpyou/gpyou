SIMNET_ENV ?= .env.simnet

# Decide which LLM to use based on USE_MOCK_LLM
# Defaults to mock profile (CPU) when USE_MOCK_LLM=1
USE_MOCK_LLM ?= 1
SIMNET_PROFILE := $(if $(filter 1,$(USE_MOCK_LLM)),mock,gpu)
LLM_BASE_URL := $(if $(filter 1,$(USE_MOCK_LLM)),http://mock-vllm:8000/v1,http://vllm:8000/v1)

simnet-up:
	LLM_BASE_URL=$(LLM_BASE_URL) docker compose --env-file $(SIMNET_ENV) --profile $(SIMNET_PROFILE) -f docker-compose.simnet.yml up --build -d

simnet-logs:
	docker compose --env-file $(SIMNET_ENV) --profile $(SIMNET_PROFILE) -f docker-compose.simnet.yml logs -f --tail=200

simnet-down:
	docker compose --env-file $(SIMNET_ENV) --profile $(SIMNET_PROFILE) -f docker-compose.simnet.yml down -v

