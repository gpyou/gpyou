use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::OnceLock;
use parking_lot::RwLock;

static RUNNING_JOBS: AtomicI32 = AtomicI32::new(0);
static MODELS: OnceLock<RwLock<Vec<String>>> = OnceLock::new();

pub fn set_running_jobs(n: i32) {
    RUNNING_JOBS.store(n.max(0), Ordering::SeqCst);
}

pub fn incr_running_jobs() {
    RUNNING_JOBS.fetch_add(1, Ordering::SeqCst);
}

pub fn decr_running_jobs() {
    RUNNING_JOBS.fetch_sub(1, Ordering::SeqCst);
}

pub fn get_running_jobs() -> i32 {
    RUNNING_JOBS.load(Ordering::SeqCst).max(0)
}

fn models_lock() -> &'static RwLock<Vec<String>> {
    MODELS.get_or_init(|| RwLock::new(Vec::new()))
}

pub fn set_models(models: Vec<String>) {
    let m = models_lock();
    let mut w = m.write();
    *w = models;
}

pub fn get_models() -> Vec<String> {
    let m = models_lock();
    m.read().clone()
}
