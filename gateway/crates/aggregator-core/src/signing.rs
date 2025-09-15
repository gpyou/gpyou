use anyhow::Result;
use ethers_core::types::Address;
use ethers_signers::{Signer, LocalWallet};

pub fn personal_sign(wallet: &LocalWallet, msg: &[u8]) -> Result<Vec<u8>> {
    let sig = futures::executor::block_on(wallet.sign_message(msg))?;
    Ok(sig.to_vec())
}

pub fn wallet_from_hex_sk(sk_hex: &str, chain_id: u64) -> Result<LocalWallet> {
    let w: LocalWallet = sk_hex.parse()?;
    Ok(w.with_chain_id(chain_id))
}

pub fn address_of(wallet: &LocalWallet) -> Address { wallet.address() }

