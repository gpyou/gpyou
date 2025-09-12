-- 0041_credit_purchases_intent.sql
ALTER TABLE credit_purchases
  ADD COLUMN IF NOT EXISTS stripe_payment_intent_id text;

-- Ensure only one purchase can reference a given PI
CREATE UNIQUE INDEX IF NOT EXISTS uq_credit_purchases_payment_intent
  ON credit_purchases(stripe_payment_intent_id)
  WHERE stripe_payment_intent_id IS NOT NULL;

