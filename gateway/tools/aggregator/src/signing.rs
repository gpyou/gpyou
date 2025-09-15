use anyhow::Result;
use ethers_core::types::{Address, H256};
use ethers_signers::{Signer, LocalWallet};

pub fn personal_sign(wallet: &LocalWallet, msg: &[u8]) -> Result<Vec<u8>> {
    // ethers-rs LocalWallet::sign_message performs EIP-191
    let sig = futures::executor::block_on(wallet.sign_message(msg))?;
    Ok(sig.to_vec())
}

pub fn wallet_from_hex_sk(sk_hex: &str, chain_id: u64) -> Result<LocalWallet> {
    let w: LocalWallet = sk_hex.parse()?;
    Ok(w.with_chain_id(chain_id))
}

pub fn address_of(wallet: &LocalWallet) -> Address { wallet.address() }

#[cfg(test)]
mod tests {
    use super::*;
    use ethers_core::types::Signature;
    use std::str::FromStr;

    #[test]
    fn personal_sign_and_recover() {
        let w = LocalWallet::from_str("0x0123456789012345678901234567890123456789012345678901234567890123").unwrap().with_chain_id(1u64);
        let msg = b"hello world";
        let sig_bytes = personal_sign(&w, msg).unwrap();
        let sig = Signature::try_from(sig_bytes.as_slice()).unwrap();
        let addr = sig.recover(msg.to_vec()).unwrap();
        assert_eq!(addr, w.address());
    }
}
