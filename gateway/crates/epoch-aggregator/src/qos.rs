use rust_decimal::Decimal;

#[derive(Debug, Clone, Default)]
pub struct ProviderStats {
    pub ok_count: u64,
    pub err_count: u64,
    pub latencies_ms: Vec<i64>,
    pub usd_total: Decimal,
    pub tokens_total: u64,
    pub provider_uuid: Option<uuid::Uuid>,
}

fn p95(vals: &[i64]) -> Option<i64> {
    if vals.is_empty() {
        return None;
    }
    let mut v = vals.to_vec();
    v.sort_unstable();
    let idx = ((v.len() as f64) * 0.95).ceil() as usize - 1;
    Some(*v.get(idx.min(v.len() - 1)).unwrap_or(&v[v.len() - 1]))
}

pub fn compute_multiplier(stats: &ProviderStats) -> Decimal {
    if stats.ok_count + stats.err_count == 0 {
        return Decimal::ONE;
    }
    let total = (stats.ok_count + stats.err_count) as f64;
    let err_rate = (stats.err_count as f64) / total; // 0..1
    let p95_ms = p95(&stats.latencies_ms).unwrap_or(0) as f64;

    // Error penalty: 0% -> 1.0, 5% -> 0.9, 10% -> 0.8, clamp to 0.7
    let err_pen = (1.0 - 2.0 * err_rate).clamp(0.7, 1.0);
    // Latency penalty: <=1000ms => 1.0, 2000ms => 0.95, 4000ms => 0.9, 8000ms => 0.85, clamp to 0.75
    let over = (p95_ms - 1000.0).max(0.0);
    let lat_pen = (1.0 - 0.0000125 * over).clamp(0.75, 1.0);
    // Uptime currently unknown → assume 1.0 (hook for future input)
    let uptime = 1.0f64;
    let mul = uptime * err_pen * lat_pen;
    Decimal::try_from(mul).unwrap_or(Decimal::ONE)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn qos_basic() {
        let mut s = ProviderStats::default();
        s.ok_count = 99;
        s.err_count = 1;
        s.latencies_ms = vec![800, 900, 1000, 1100, 2000, 3000];
        let m = compute_multiplier(&s);
        assert!(m > Decimal::new(85, 2)); // > 0.85
        assert!(m <= Decimal::ONE);
    }
}
