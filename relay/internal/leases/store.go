package leases

// StoreIface abstracts lease storage (memory or Redis).
type StoreIface interface {
    New(jobID, providerID string) (Lease, error)
    Refresh(leaseID string) (Lease, bool)
    Get(leaseID string) (Lease, bool)
    Close()
}

