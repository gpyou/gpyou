-- 0016_eip712_receipts.sql — EIP-712 receipt fields

ALTER TABLE usage_receipts
  ADD COLUMN IF NOT EXISTS body_keccak256   bytea,
  ADD COLUMN IF NOT EXISTS eip712_kid       smallint,
  ADD COLUMN IF NOT EXISTS eip712_sig       bytea,
  ADD COLUMN IF NOT EXISTS eip712_signer    bytea; -- 20 bytes

-- Helpful index
CREATE INDEX IF NOT EXISTS idx_receipts_eip712_kid ON usage_receipts(eip712_kid);

