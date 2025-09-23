use anyhow::{Context, Result};
use ethers_contract::abigen;
use ethers_core::types::{Address, H256, U256};
use ethers_providers::{Provider, Http};
use ethers_signers::{LocalWallet, Signer};
use std::sync::Arc;

abigen!(
    MerklePayouts,
    "abi/MerklePayouts.json",
);

abigen!(
    Erc20,
    r#"[
        {"type":"function","name":"balanceOf","inputs":[{"name":"account","type":"address"}],"outputs":[{"name":"","type":"uint256"}],"stateMutability":"view"}
    ]"#,
);

pub type EProvider = Provider<Http>;
pub type EClient = ethers_middleware::SignerMiddleware<EProvider, LocalWallet>;

pub fn connect_provider(rpc_url: &str) -> Result<EProvider> { Ok(Provider::<Http>::try_from(rpc_url)?) }
pub fn wallet_from_key(pk_hex: &str, chain_id: u64) -> Result<LocalWallet> { Ok(pk_hex.parse::<LocalWallet>()?.with_chain_id(chain_id)) }
pub fn client_with_wallet(rpc: &str, chain_id: u64, pk_hex: &str) -> Result<(Arc<EClient>, Address)> {
    let provider = connect_provider(rpc)?;
    let wallet = wallet_from_key(pk_hex, chain_id)?;
    let addr = wallet.address();
    let client = Arc::new(ethers_middleware::SignerMiddleware::new(provider, wallet));
    Ok((client, addr))
}

pub fn contract(client: Arc<EClient>, addr: Address) -> MerklePayouts<EClient> { MerklePayouts::new(addr, client) }

pub async fn get_epoch<M: ethers_providers::Middleware + 'static>(client: &MerklePayouts<M>, epoch_id: u64) -> Result<([u8; 32], String, u64)> {
    let ep = client.epochs(epoch_id).call().await?;
    Ok((ep.0, ep.1, ep.2))
}

pub async fn submit_root<'a, M: ethers_providers::Middleware + 'static>(
    client: &MerklePayouts<M>,
    epoch_id: u64,
    merkle_root: [u8; 32],
    manifest_uri: &'a str,
    from: Address,
) -> Result<H256> {
    let tx = client
        .submit_root(epoch_id, merkle_root, manifest_uri.to_string())
        .from(from);
    let pending = tx.send().await?;
    let receipt = pending.await?.context("no receipt")?;
    Ok(receipt.transaction_hash)
}

pub async fn get_token_address<M: ethers_providers::Middleware + 'static>(client: &MerklePayouts<M>) -> Result<Address> { Ok(client.token().call().await?) }

pub async fn erc20_balance_of<M: ethers_providers::Middleware + 'static>(provider: std::sync::Arc<M>, token: Address, account: Address) -> Result<U256> {
    let erc = Erc20::new(token, provider);
    Ok(erc.balance_of(account).call().await?)
}
