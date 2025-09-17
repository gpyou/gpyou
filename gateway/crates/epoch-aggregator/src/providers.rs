use anyhow::{Context, Result};
use ethers_contract::abigen;
use ethers_core::types::{Address, H256};
use ethers_providers::{Http, Provider};
use std::collections::HashMap;
use std::convert::TryFrom;
use std::sync::Arc;
use tokio::sync::Mutex;

abigen!(
    ProviderRegistryContract,
    r"[
        function getProvider(bytes32 providerId) view returns (address payout, string uri, uint8 status)
    ]"
);

#[derive(Clone, Default)]
pub struct ProviderRegistry {
    cache: Arc<Mutex<HashMap<H256, Option<Address>>>>,
    contract: Option<Arc<ProviderRegistryContract<Provider<Http>>>>,
}

impl ProviderRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn connect(rpc_url: Option<&str>, contract_addr: Option<&str>) -> Result<Self> {
        let mut registry = Self::default();
        if let (Some(rpc), Some(addr_str)) = (rpc_url, contract_addr) {
            let provider = Provider::<Http>::try_from(rpc).context("provider registry rpc")?;
            let client = Arc::new(provider);
            let addr: Address = addr_str.parse().context("provider registry address")?;
            let contract = ProviderRegistryContract::new(addr, Arc::clone(&client));
            registry.contract = Some(Arc::new(contract));
        }
        Ok(registry)
    }

    pub async fn connect_from_env() -> Result<Self> {
        let rpc_url = std::env::var("PROVIDER_REGISTRY_RPC_URL").ok();
        let addr = std::env::var("PROVIDER_REGISTRY_ADDR").ok();
        Self::connect(rpc_url.as_deref(), addr.as_deref()).await
    }

    pub async fn resolve(&self, provider_id: H256) -> Result<Option<Address>> {
        if let Some(cached) = self.cache.lock().await.get(&provider_id).cloned() {
            return Ok(cached);
        }
        let resolved = if let Some(contract) = &self.contract {
            let (payout, _, status) = contract
                .get_provider(provider_id.into())
                .call()
                .await
                .context("provider registry call")?;
            if payout == Address::zero() || status == 0 {
                None
            } else {
                Some(payout)
            }
        } else {
            None
        };
        self.cache.lock().await.insert(provider_id, resolved);
        Ok(resolved)
    }

    pub async fn insert_override(&self, provider_id: H256, payout: Address) {
        self.cache.lock().await.insert(provider_id, Some(payout));
    }

    #[allow(dead_code)]
    pub async fn insert_null(&self, provider_id: H256) {
        self.cache.lock().await.insert(provider_id, None);
    }
}
