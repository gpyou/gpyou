#[derive(Debug, Clone, Copy)]
pub enum Reason {
    MissingSig,
    Duplicate,
    Negative,
    TimestampOutOfWindow,
    BadTimestamp,
    BadAccount,
    ZScore,
    Dust,
}

impl ToString for Reason {
    fn to_string(&self) -> String {
        match self {
            Reason::MissingSig => "missing_sig",
            Reason::Duplicate => "duplicate_job_account",
            Reason::Negative => "negative_amount",
            Reason::TimestampOutOfWindow => "timestamp_out_of_window",
            Reason::BadTimestamp => "bad_timestamp",
            Reason::BadAccount => "bad_account",
            Reason::ZScore => "zscore",
            Reason::Dust => "dust",
        }.into()
    }
}

