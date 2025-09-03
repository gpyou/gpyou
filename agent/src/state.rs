use std::sync::atomic::{AtomicI32, Ordering};

static RUNNING_JOBS: AtomicI32 = AtomicI32::new(0);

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

