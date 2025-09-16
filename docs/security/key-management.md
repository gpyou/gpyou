# API Key Management

This project supports organization-scoped API keys with scopes, rotation, and safe deactivation.

Migration `0051_api_keys_rate_limits_rotation.sql` adds:

- `api_keys.rl_refill` (int) – sustained rate limit tokens/second
- `api_keys.rl_burst` (int) – burst capacity
- `api_keys.rotated_at` (timestamptz) – when the key was rotated (new replacement issued)
- `api_keys.replaced_by` (uuid) – the key that replaces this one
- `api_keys.disabled_at` (timestamptz) – when this key was fully disabled (no longer accepted)

Verification semantics in Gateway:

- Disabled keys (`disabled_at IS NOT NULL`) are rejected.
- Rotated keys remain valid until explicitly disabled; issue the replacement and gradually migrate clients before setting `disabled_at`.

Scopes:

- Column `api_keys.scopes text[]` is enforced by routes at the application layer. Recommended scopes:
  - `models:read`, `models:write`
  - `usage:read`
  - `billing:write`
  - `*` (admin/dev only)

Operational guidance:

1. Create a replacement key; set `replaced_by` on the old key; optionally set `rotated_at` now.
2. Update clients to use the new key.
3. Once traffic has drained, set `disabled_at` on the old key. It is immediately rejected by the Gateway.

