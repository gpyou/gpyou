# API Key Management

Support for org-scoped API keys with scopes, rotation, and deactivation.

Migration `0051_api_keys_rate_limits_rotation.sql` adds:

- `api_keys.rl_refill` (int) – sustained rate limit tokens/second
- `api_keys.rl_burst` (int) – burst capacity
- `api_keys.rotated_at` (timestamptz) – when a key is rotated
- `api_keys.replaced_by` (uuid) – replacement key id
- `api_keys.disabled_at` (timestamptz) – key deactivated (rejected by Gateway)

Verification semantics:

- Keys with `disabled_at` set are rejected.
- Rotated keys remain usable until disabled; migrate clients, then set `disabled_at`.

Scopes:

- `api_keys.scopes text[]` is enforced at the application layer. Suggested scopes: `models:read`, `models:write`, `usage:read`, `billing:write`, `*` (admin/dev).

Rotation flow:

1. Create new key; set `replaced_by` and optionally `rotated_at` on the old key.
2. Update clients to use the new key.
3. Set `disabled_at` on old key to block further usage.

