# Gateway

## Pricing Models

Dynamic pricing overrides are stored in the `pricing_models` table. Columns:

| column | type | notes |
| --- | --- | --- |
| `model` | text | model identifier (lowercase) |
| `usd_per_1k_prompt` | double precision | USD cost per 1k prompt tokens |
| `usd_per_1k_output` | double precision | USD cost per 1k output tokens |
| `wu_per_1k_prompt` | double precision | Workunit rate per 1k prompt tokens |
| `wu_per_1k_output` | double precision | Workunit rate per 1k output tokens |
| `effective_from` | timestamptz | row is active from this timestamp |

### Admin endpoint

`POST /v1/admin/pricing`

Admin endpoints require an authenticated session; API keys alone are rejected. The browser must
include session cookies (e.g. `credentials: "include"`).

Upserts a pricing row and clears its cache. Example payload:

```json
{
  "model": "gpt-4",
  "usd_per_1k_prompt": 0.001,
  "usd_per_1k_output": 0.002,
  "wu_per_1k_prompt": 0.5,
  "wu_per_1k_output": 0.5,
  "effective_from": "2024-01-01T00:00:00Z"
}
```

If `effective_from` is omitted, the current timestamp is used.
