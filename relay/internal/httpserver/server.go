// relay/internal/httpserver/server.go
package httpserver

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"net/http/pprof"
	"net/url"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/gpyou/relay/internal/auth"
	"github.com/gpyou/relay/internal/config"
	"github.com/gpyou/relay/internal/leases"
	"github.com/gpyou/relay/internal/metrics"
	"github.com/gpyou/relay/internal/registry"
	"github.com/gpyou/relay/internal/studio"
	"github.com/gpyou/relay/internal/scheduler"
	"github.com/gpyou/relay/internal/types"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"github.com/gorilla/websocket"
	"sync"
)

type Server struct {
	log  *slog.Logger
	cfg  config.Config
	reg  registry.Store
	sch  *scheduler.Scheduler
	ls   leases.StoreIface
	pkey *auth.ProviderKeyAuth
	// readonly is dynamic; can be toggled by leader election
	readonly atomic.Bool
	router   http.Handler
	prog     *studio.ProgressDebouncer

	// WS hub: providerID -> client
	wsMu    sync.RWMutex
	wsConns map[string]*wsClient
	// Assignment queue per provider for WS push / pull fallback
	qMu     sync.Mutex
	assignQ map[string][]types.WSAssignment
}

func New(log *slog.Logger, cfg config.Config, reg registry.Store, sch *scheduler.Scheduler, ls leases.StoreIface) *Server {
	s := &Server{
		log:  log,
		cfg:  cfg,
		reg:  reg,
		sch:  sch,
		ls:   ls,
		pkey: auth.NewProviderKeyAuthFromEnv(),
		prog: studio.NewProgressDebouncer(),
	}
	s.wsConns = make(map[string]*wsClient)
	s.assignQ = make(map[string][]types.WSAssignment)
	s.readonly.Store(cfg.Readonly)
	r := chi.NewRouter()

	// CORS: simple dev-friendly middleware; allow JSON posts from browsers
	// Must be registered before any routes to avoid chi panic.
	r.Use(corsMiddleware)

	// Health & metrics
	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	r.Get("/readyz", s.readyz)
	r.Handle("/metrics", promhttp.Handler())

	// pprof (enable only if you expose internally)
	r.HandleFunc("/debug/pprof/", pprof.Index)
	r.HandleFunc("/debug/pprof/cmdline", pprof.Cmdline)
	r.HandleFunc("/debug/pprof/profile", pprof.Profile)
	r.HandleFunc("/debug/pprof/symbol", pprof.Symbol)
	r.HandleFunc("/debug/pprof/trace", pprof.Trace)

    // v0 endpoints
    r.Post("/v1/provider/heartbeat", s.providerHeartbeat)
<<<<<<< HEAD
=======
    r.Get("/v1/provider/ws", s.providerWS)
>>>>>>> origin/main
    r.Get("/v1/providers", s.listProviders)
    r.Post("/v1/jobs/assign", s.jobsAssign)
    r.Post("/v1/jobs/release", s.jobsRelease)
    // Pull fallback: providers may poll for assignments
    r.Post("/v1/jobs/claim", s.jobsClaim)

	// Back-compat aliases used by current Gateway
	r.Post("/v1/schedule/chat", s.scheduleChat)
	r.Post("/v1/decisions/{id}/finish", s.jobsRelease)

	// Studio progress forwarder (Agent -> Relay -> Gateway)
	r.Post("/v1/studio/leases/{lease_id}/progress", s.studioProgress)

	// Internal assignment endpoint: Relay selects providers and persists leases in Gateway DB
	r.Post("/internal/relay/assign", s.internalAssign)

	s.router = r
	return s
}

// ServeHTTP implements http.Handler for Server by delegating to inner router.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) { s.router.ServeHTTP(w, r) }

// Readonly returns current readonly state.
func (s *Server) Readonly() bool { return s.readonly.Load() }

// SetReadonly toggles scheduling availability.
func (s *Server) SetReadonly(v bool) { s.readonly.Store(v) }

func (s *Server) decode(w http.ResponseWriter, r *http.Request, v any) bool {
	if ct := r.Header.Get("content-type"); !strings.HasPrefix(ct, "application/json") {
		http.Error(w, "content-type must be application/json", http.StatusUnsupportedMediaType)
		return false
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		var mb *http.MaxBytesError
		if errors.As(err, &mb) {
			http.Error(w, "body too large", http.StatusRequestEntityTooLarge)
		} else {
			http.Error(w, "bad json", http.StatusBadRequest)
		}
		return false
	}
	return true
}

func (s *Server) write(w http.ResponseWriter, code int, v any) {
	w.Header().Set("content-type", "application/json")
	w.WriteHeader(code)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		if s.log != nil {
			s.log.Warn("failed to encode response", "err", err)
		}
	}
}

type studioProgressReq struct {
    Pct     *float32 `json:"pct,omitempty"`
    Stage   *string  `json:"stage,omitempty"`
    Message *string  `json:"message,omitempty"`
    Preview *string  `json:"preview,omitempty"`
}

// Accepts agent progress and forwards (debounced) to Gateway internal endpoint.
func (s *Server) studioProgress(w http.ResponseWriter, r *http.Request) {
    leaseID := chi.URLParam(r, "lease_id")
    var req studioProgressReq
    if !s.decode(w, r, &req) { return }

    // Debounce to reduce chatter
    if !s.prog.Allow(leaseID, 500*time.Millisecond) {
        w.WriteHeader(http.StatusNoContent)
        return
    }

    if s.cfg.GatewayBaseURL == "" {
        http.Error(w, "gateway base url not configured", http.StatusFailedDependency)
        return
    }
    // Forward to Gateway internal
    gwURL := strings.TrimRight(s.cfg.GatewayBaseURL, "/") + "/internal/gateway/studio/" + leaseID + "/progress"
    ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
    defer cancel()
    buf, _ := json.Marshal(req)
    httpReq, _ := http.NewRequestWithContext(ctx, http.MethodPost, gwURL, strings.NewReader(string(buf)))
    httpReq.Header.Set("content-type", "application/json")
    if s.cfg.GatewayInternalKey != "" {
        httpReq.Header.Set("Authorization", "Bearer "+s.cfg.GatewayInternalKey)
    }
    resp, err := http.DefaultClient.Do(httpReq)
    if err != nil {
        http.Error(w, "gateway forward failed", http.StatusBadGateway)
        return
    }
    defer resp.Body.Close()
    w.WriteHeader(resp.StatusCode)
}

// corsMiddleware sets permissive CORS headers suitable for local development
// and handles OPTIONS preflight requests.
func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
		} else {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		}
		w.Header().Set("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Provider-Key, Authorization")

		if r.Method == http.MethodOptions {
			// Preflight OK
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) providerHeartbeat(w http.ResponseWriter, r *http.Request) {
	var hb types.Heartbeat
	if !s.decode(w, r, &hb) {
		metrics.HeartbeatTotal.WithLabelValues("bad").Inc()
		return
	}
	if hb.ProviderID == "" || hb.ProviderURL == "" {
		metrics.HeartbeatTotal.WithLabelValues("bad").Inc()
		http.Error(w, "missing provider_id/provider_url", http.StatusBadRequest)
		return
	}
	// Validate provider URL to guard against SSRF / bad endpoints
	if err := validateProviderURL(hb.ProviderURL); err != nil {
		metrics.HeartbeatTotal.WithLabelValues("bad").Inc()
		http.Error(w, "invalid provider_url: "+err.Error(), http.StatusBadRequest)
		return
	}

	// Optional provider key check (set RELAY_PROVIDER_KEYS to enable)
	if s.pkey.Enabled() {
		presented := r.Header.Get("X-Provider-Key")
		if !s.pkey.Check(hb.ProviderID, presented) {
			metrics.HeartbeatTotal.WithLabelValues("unauth").Inc()
			http.Error(w, "unauthorized provider", http.StatusUnauthorized)
			return
		}
	}

	hb.Ts = time.Now()
	s.reg.Upsert(hb)
	metrics.HeartbeatTotal.WithLabelValues("ok").Inc()
	metrics.ProvidersGauge.Set(float64(s.reg.Size()))
	w.WriteHeader(http.StatusNoContent)
}

<<<<<<< HEAD
// listProviders returns a read-only snapshot suitable for dashboards.
// It intentionally omits sensitive fields and normalizes structure.
func (s *Server) listProviders(w http.ResponseWriter, r *http.Request) {
    // Build rows from registry snapshot
    snap := s.reg.Snapshot()
    now := time.Now()
    type gpu struct {
        Name   string  `json:"name,omitempty"`
        VRAMGB float64 `json:"vram_gb,omitempty"`
    }
=======
// ——— Provider WebSocket (agent NAT path) ———

type wsClient struct {
    id   string
    conn *websocket.Conn
}

func (s *Server) providerWS(w http.ResponseWriter, r *http.Request) {
    // provider id from query param
    id := r.URL.Query().Get("id")
    if id == "" {
        http.Error(w, "missing provider id (query id)", http.StatusBadRequest)
        return
    }
    // Optional provider key check
    if s.pkey.Enabled() {
        if !s.pkey.Check(id, r.Header.Get("X-Provider-Key")) {
            http.Error(w, "unauthorized provider", http.StatusUnauthorized)
            return
        }
    }
    // Upgrade
    up := websocket.Upgrader{
        CheckOrigin: func(r *http.Request) bool { return true },
        EnableCompression: true,
    }
    c, err := up.Upgrade(w, r, nil)
    if err != nil { return }

    // Replace any existing connection
    s.wsMu.Lock()
    if prev, ok := s.wsConns[id]; ok {
        _ = prev.conn.Close()
    }
    s.wsConns[id] = &wsClient{id: id, conn: c}
    s.wsMu.Unlock()

    // Send hello
    _ = c.WriteJSON(types.WSRelayMsg{Type: "hello", Role: "provider"})

    // Attempt to drain any queued assignments immediately
    s.pushQueuedAssignments(id)

    // Heartbeat/idle management
    idle := 60 * time.Second
    _ = c.SetReadDeadline(time.Now().Add(idle))
    c.SetPongHandler(func(string) error {
        return c.SetReadDeadline(time.Now().Add(idle))
    })

    // Read loop: provider -> relay messages
    for {
        var msg types.WSProviderMsg
        if err := c.ReadJSON(&msg); err != nil {
            break
        }
        switch strings.ToLower(msg.Type) {
        case "keepalive":
            if msg.LeaseID != "" {
                s.ls.Refresh(msg.LeaseID)
            }
        default:
            // ignore
        }
    }

    // cleanup
    s.wsMu.Lock()
    if cur, ok := s.wsConns[id]; ok && cur.conn == c {
        delete(s.wsConns, id)
    }
    s.wsMu.Unlock()
    _ = c.Close()
}

// pushQueuedAssignments flushes any queued assignments to a connected client.
func (s *Server) pushQueuedAssignments(providerID string) {
    s.wsMu.RLock()
    cli, ok := s.wsConns[providerID]
    s.wsMu.RUnlock()
    if !ok { return }
    // Pop snapshot of queue under lock
    s.qMu.Lock()
    items := s.assignQ[providerID]
    if len(items) > 0 { s.assignQ[providerID] = nil }
    s.qMu.Unlock()
    if len(items) == 0 { return }
    // Send in a single envelope
    _ = cli.conn.WriteJSON(types.WSRelayMsg{Type: "assign", Assignments: items})
}

// listProviders returns a read-only snapshot suitable for dashboards with optional filters and pagination.
// Query params:
//   - region: string (case-insensitive)
//   - offset: int >= 0 (default 0)
//   - limit:  int [1,500] (default 100)
func (s *Server) listProviders(w http.ResponseWriter, r *http.Request) {
    q := r.URL.Query()
    region := strings.TrimSpace(q.Get("region"))
    offset := 0
    limit := 100
    if v := strings.TrimSpace(q.Get("offset")); v != "" {
        if n, err := strconv.Atoi(v); err == nil && n >= 0 { offset = n }
    }
    if v := strings.TrimSpace(q.Get("limit")); v != "" {
        if n, err := strconv.Atoi(v); err == nil {
            if n < 1 { n = 1 }
            if n > 500 { n = 500 }
            limit = n
        }
    }

    snap := s.reg.Snapshot()
    now := time.Now()

    type gpu struct { Name string `json:"name,omitempty"`; VRAMGB float64 `json:"vram_gb,omitempty"` }
>>>>>>> origin/main
    type row struct {
        ProviderID      string   `json:"provider_id"`
        ProviderURL     string   `json:"provider_url"`
        Region          string   `json:"region"`
        GPUs            []gpu    `json:"gpus"`
        AvailableVRAMGB float64  `json:"available_vram_gb"`
        RunningJobs     int      `json:"running_jobs"`
        MaxConcurrency  int      `json:"max_concurrency"`
        PerfNorm        float64  `json:"perf_norm"`
        WarmModels      int      `json:"warm_models"`
        Models          []string `json:"models"`
        P95ms           float64  `json:"p95_ms,omitempty"`
        Version         string   `json:"version,omitempty"`
        LastHeartbeat   int64    `json:"last_heartbeat_unix"`
<<<<<<< HEAD
        Status          string   `json:"status"` // healthy|degraded|offline
    }
    out := make([]row, 0, len(snap))
    for _, p := range snap {
        hb := p.HB
        // Normalize legacy single gpu field
        gpus := hb.GPUs
        if len(gpus) == 0 && hb.GPU != nil {
            gpus = []types.GPU{*hb.GPU}
        }
        // Health derived from heartbeat timestamp vs TTL
        status := "healthy"
        age := now.Sub(hb.Ts)
        if age > s.cfg.HeartbeatTTL {
            status = "offline"
        } else if age > (s.cfg.HeartbeatTTL / 2) {
            status = "degraded"
        }
        rr := row{
            ProviderID:      hb.ProviderID,
            ProviderURL:     hb.ProviderURL,
            Region:          hb.Region,
            AvailableVRAMGB: hb.AvailableVRAM,
            RunningJobs:     hb.RunningJobs,
            MaxConcurrency:  hb.MaxConcurrency,
            PerfNorm:        hb.PerfNorm,
            WarmModels:      len(hb.Cache.BaseModels),
            Models:          hb.Models,
            P95ms:           hb.P95ms,
            Version:         hb.Version,
            LastHeartbeat:   hb.Ts.Unix(),
            Status:          status,
        }
        if len(gpus) > 0 {
            rr.GPUs = make([]gpu, 0, len(gpus))
            for _, g := range gpus {
                rr.GPUs = append(rr.GPUs, gpu{Name: g.Name, VRAMGB: g.VRAMGB})
            }
        }
        out = append(out, rr)
    }
    s.write(w, http.StatusOK, map[string]any{"providers": out})
=======
        Status          string   `json:"status"`
    }

    // Collect and filter
    type item struct { HB types.Heartbeat }
    items := make([]item, 0, len(snap))
    for _, p := range snap {
        hb := p.HB
        if region != "" && hb.Region != "" && !strings.EqualFold(region, hb.Region) { continue }
        items = append(items, item{HB: hb})
    }
    // Sort by most recent heartbeat
    sort.Slice(items, func(i, j int) bool { return items[i].HB.Ts.After(items[j].HB.Ts) })

    total := len(items)
    if offset > total { offset = total }
    end := offset + limit
    if end > total { end = total }

    out := make([]row, 0, end-offset)
    for _, it := range items[offset:end] {
        hb := it.HB
        gpus := hb.GPUs
        if len(gpus) == 0 && hb.GPU != nil { gpus = []types.GPU{*hb.GPU} }
        status := "healthy"
        age := now.Sub(hb.Ts)
        if age > s.cfg.HeartbeatTTL { status = "offline" } else if age > (s.cfg.HeartbeatTTL/2) { status = "degraded" }
        rr := row{
            ProviderID: hb.ProviderID,
            ProviderURL: hb.ProviderURL,
            Region: hb.Region,
            AvailableVRAMGB: hb.AvailableVRAM,
            RunningJobs: hb.RunningJobs,
            MaxConcurrency: hb.MaxConcurrency,
            PerfNorm: hb.PerfNorm,
            WarmModels: len(hb.Cache.BaseModels),
            Models: hb.Models,
            P95ms: hb.P95ms,
            Version: hb.Version,
            LastHeartbeat: hb.Ts.Unix(),
            Status: status,
        }
        if len(gpus) > 0 {
            rr.GPUs = make([]gpu, 0, len(gpus))
            for _, g := range gpus { rr.GPUs = append(rr.GPUs, gpu{Name: g.Name, VRAMGB: g.VRAMGB}) }
        }
        out = append(out, rr)
    }

    resp := map[string]any{
        "providers": out,
        "total": total,
        "offset": offset,
        "limit": limit,
    }
    if offset+limit < total { resp["next_offset"] = offset + limit }
    s.write(w, http.StatusOK, resp)
>>>>>>> origin/main
}

// Back-compat with Gateway’s /v1/schedule/chat
func (s *Server) scheduleChat(w http.ResponseWriter, r *http.Request) {
	if s.Readonly() {
		metrics.DecisionTotal.WithLabelValues("error", "false").Inc()
		http.Error(w, "scheduler in read-only mode", http.StatusServiceUnavailable)
		return
	}
	var req types.ScheduleChatRequest
	if !s.decode(w, r, &req) {
		metrics.DecisionTotal.WithLabelValues("bad", "false").Inc()
		return
	}
	// bridge legacy lease_id → sticky_lease
	if req.StickyLease == "" && req.LeaseID != "" {
		req.StickyLease = req.LeaseID
	}
	resp, ok := s.sch.ScheduleChat(req)
	if !ok {
		metrics.DecisionTotal.WithLabelValues("none", "false").Inc()
		http.Error(w, "no providers", http.StatusServiceUnavailable)
		return
	}
	hedged := "false"
	if resp.Backup != nil {
		hedged = "true"
	}
	metrics.DecisionTotal.WithLabelValues("ok", hedged).Inc()

	code := http.StatusOK
	if resp.Backup != nil {
		code = http.StatusAccepted
	}
	s.write(w, code, resp)
}

// New surface: /v1/jobs/assign (maps to schedule)
func (s *Server) jobsAssign(w http.ResponseWriter, r *http.Request) {
	if s.Readonly() {
		metrics.DecisionTotal.WithLabelValues("error", "false").Inc()
		http.Error(w, "scheduler in read-only mode", http.StatusServiceUnavailable)
		return
	}
	var req types.AssignRequest
	if !s.decode(w, r, &req) {
		metrics.DecisionTotal.WithLabelValues("bad", "false").Inc()
		return
	}
	resp, ok := s.sch.AssignCompat(req)
	if !ok {
		metrics.DecisionTotal.WithLabelValues("none", "false").Inc()
		http.Error(w, "no providers", http.StatusServiceUnavailable)
		return
	}
	hedged := "false"
	if resp.Backup != nil {
		hedged = "true"
	}
	metrics.DecisionTotal.WithLabelValues("ok", hedged).Inc()

	code := http.StatusOK
	if resp.Backup != nil {
		code = http.StatusAccepted
	}
	s.write(w, code, resp)
}

// Accepts both /v1/jobs/release and /v1/decisions/{id}/finish
func (s *Server) jobsRelease(w http.ResponseWriter, r *http.Request) {
    var rr types.ReleaseRequest
    if !s.decode(w, r, &rr) {
        w.WriteHeader(http.StatusNoContent)
        return
    }
    if id := chi.URLParam(r, "id"); id != "" {
        rr.DecisionID = id
    }
    s.sch.OnRelease(rr)
    if !rr.OK {
        metrics.LeaseCanceledTotal.Inc()
    }
    w.WriteHeader(http.StatusNoContent)
}

// ——— Internal: Gateway → Relay assignment with centralized leases in Gateway DB ———
type internalAssignReq struct {
	JobID      string `json:"job_id"`
	Model      string `json:"model"`
	Region     string `json:"region,omitempty"`
	Priority   string `json:"priority,omitempty"`
	GPUCount   int    `json:"gpu_count,omitempty"`
	AllowHedge bool   `json:"allow_hedge,omitempty"`
}
type leaseCreateReq struct {
	JobID   string        `json:"job_id"`
	RelayID string        `json:"relay_id"`
	Leases  []leaseCreate `json:"leases"`
}
type leaseCreate struct {
	ProviderID string `json:"provider_id"`
	TTLSeconds int    `json:"ttl_seconds"`
}
type leaseCreateResp struct {
	LeaseIDs []string `json:"lease_ids"`
}
type internalAssignResp struct {
	DecisionID   string                `json:"decision_id"`
	HedgeAfterMS int                   `json:"hedge_after_ms"`
	Primary      types.ProviderTarget  `json:"primary"`
	Backup       *types.ProviderTarget `json:"backup,omitempty"`
	LeaseIDs     []string              `json:"lease_ids"`
}

func (s *Server) internalAssign(w http.ResponseWriter, r *http.Request) {
	if s.Readonly() {
		metrics.DecisionTotal.WithLabelValues("error", "false").Inc()
		http.Error(w, "scheduler in read-only mode", http.StatusServiceUnavailable)
		return
	}
	var req internalAssignReq
	if !s.decode(w, r, &req) {
		metrics.DecisionTotal.WithLabelValues("bad", "false").Inc()
		return
	}
	if req.JobID == "" || req.Model == "" {
		http.Error(w, "missing job_id/model", http.StatusBadRequest)
		return
	}
	// Schedule
	// default priority if empty
	prio := req.Priority
	if prio == "" {
		prio = "standard"
	}
	resp, ok := s.sch.ScheduleChat(types.ScheduleChatRequest{
		JobID: req.JobID, Region: req.Region, Kind: "llm.chat", Model: req.Model,
		Priority: prio, GPUCount: req.GPUCount, AllowHedge: req.AllowHedge,
	})
	if !ok {
		metrics.DecisionTotal.WithLabelValues("none", "false").Inc()
		http.Error(w, "no providers", http.StatusServiceUnavailable)
		return
	}
	hedged := "false"
	if resp.Backup != nil {
		hedged = "true"
	}
	metrics.DecisionTotal.WithLabelValues("ok", hedged).Inc()

	// Call Gateway to persist leases
	if s.cfg.GatewayBaseURL == "" {
		http.Error(w, "gateway base url not configured", http.StatusFailedDependency)
		return
	}
	// Build lease list: primary + optional backup
	lc := leaseCreateReq{JobID: req.JobID, RelayID: s.cfg.Region}
	ttl := int(s.cfg.LeaseTTL.Seconds())
	lc.Leases = append(lc.Leases, leaseCreate{ProviderID: resp.Primary.ProviderID, TTLSeconds: ttl})
	if resp.Backup != nil {
		lc.Leases = append(lc.Leases, leaseCreate{ProviderID: resp.Backup.ProviderID, TTLSeconds: ttl})
	}
	// POST to Gateway
	gwURL := strings.TrimRight(s.cfg.GatewayBaseURL, "/") + "/internal/gateway/lease/create"
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	buf, _ := json.Marshal(lc)
	httpReq, _ := http.NewRequestWithContext(ctx, http.MethodPost, gwURL, strings.NewReader(string(buf)))
	httpReq.Header.Set("content-type", "application/json")
	if s.cfg.GatewayInternalKey != "" {
		httpReq.Header.Set("Authorization", "Bearer "+s.cfg.GatewayInternalKey)
	}
	httpResp, err := http.DefaultClient.Do(httpReq)
	if err != nil || httpResp.StatusCode >= 300 {
		http.Error(w, "gateway lease create failed", http.StatusBadGateway)
		return
	}
	var lr leaseCreateResp
	if e := json.NewDecoder(httpResp.Body).Decode(&lr); e != nil {
		http.Error(w, "bad gateway response", http.StatusBadGateway)
		return
	}

	// Fanout metrics
	fanout := float64(len(lc.Leases))
	metrics.HedgeFanoutGauge.WithLabelValues(req.Model).Set(fanout)
	metrics.HedgeFanoutHistogram.WithLabelValues(req.Model).Observe(fanout)

    out := internalAssignResp{
        DecisionID:   resp.DecisionID,
        HedgeAfterMS: resp.HedgeAfterMS,
        Primary:      resp.Primary,
        Backup:       resp.Backup,
        LeaseIDs:     lr.LeaseIDs,
    }
    // Stage push to providers (WS or pull)
    providers := []string{out.Primary.ProviderID}
    if out.Backup != nil { providers = append(providers, out.Backup.ProviderID) }
    ttlSecs := int(s.cfg.LeaseTTL.Seconds())
    for i, pid := range providers {
        if i < len(out.LeaseIDs) {
            s.enqueueAssignment(pid, out.LeaseIDs[i], ttlSecs)
        }
    }
    s.write(w, http.StatusOK, out)
}

// enqueueAssignment stages an assignment for a provider and attempts immediate WS push.
func (s *Server) enqueueAssignment(providerID, leaseID string, ttlSeconds int) {
    if providerID == "" || leaseID == "" { return }
    a := types.WSAssignment{LeaseID: leaseID, TTLSeconds: ttlSeconds}
    s.qMu.Lock()
    s.assignQ[providerID] = append(s.assignQ[providerID], a)
    s.qMu.Unlock()
    s.pushQueuedAssignments(providerID)
}

// ---- URL validation helpers ----

func validateProviderURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil {
		return err
	}
	// Require http/https and no credentials
	if u.Scheme != "http" && u.Scheme != "https" {
		return errf("unsupported scheme %q", u.Scheme)
	}
	if u.User != nil {
		return errf("userinfo not allowed")
	}
	if u.Host == "" {
		return errf("missing host")
	}
	// Disallow fragments; path should be empty or "/"
	if u.Fragment != "" {
		return errf("fragments not allowed")
	}
	if u.Path != "" && u.Path != "/" {
		return errf("path must be empty or '/'")
	}

	host := u.Host
	// Strip port if present
	if h, _, e := net.SplitHostPort(u.Host); e == nil {
		host = h
	}

	// If literal IP, enforce public/global
	if ip := net.ParseIP(host); ip != nil {
		if isUnsafeIP(ip) {
			return errf("ip %s not allowed", ip.String())
		}
		return nil
	}

	// Optional: best-effort DNS resolution to catch internal targets
	if strings.EqualFold(getenvDefault("RELAY_RESOLVE_HOSTNAMES", "false"), "true") {
		ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
		defer cancel()
		addrs, e := net.DefaultResolver.LookupIPAddr(ctx, host)
		if e == nil {
			for _, a := range addrs {
				if isUnsafeIP(a.IP) {
					return errf("hostname resolves to disallowed ip %s", a.IP.String())
				}
			}
		}
	}
	return nil
}

func isUnsafeIP(ip net.IP) bool {
	// Treat loopback, private RFC1918, link-local, multicast, unspecified, and CGNAT as unsafe.
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() || ip.IsUnspecified() {
		return true
	}
	// Common cloud metadata endpoint
	if ip.String() == "169.254.169.254" {
		return true
	}
	// CGNAT 100.64.0.0/10
	_, cgn, _ := net.ParseCIDR("100.64.0.0/10")
	return cgn.Contains(ip)
}

// lightweight error builder (avoids importing fmt)
type simpleErr string

func (e simpleErr) Error() string { return string(e) }

func errf(s string, args ...any) error {
	// minimal %v substitution to keep deps tiny
	if len(args) == 0 {
		return simpleErr(s)
	}
	var b strings.Builder
	b.WriteString(s)
	for _, a := range args {
		b.WriteString(" ")
		b.WriteString(toString(a))
	}
	return simpleErr(b.String())
}

func toString(a any) string {
	switch v := a.(type) {
	case string:
		return v
	case net.IP:
		return v.String()
	default:
		return "<val>"
	}
}

func getenvDefault(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

// readiness endpoint handler
func (s *Server) readyz(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 500*time.Millisecond)
	defer cancel()
	if err := s.reg.Ready(ctx); err != nil {
		http.Error(w, "registry not ready", http.StatusServiceUnavailable)
		return
	}
	// surface scheduling status via header
	if s.Readonly() {
		w.Header().Set("X-Relay-Scheduling", "disabled")
	} else {
		w.Header().Set("X-Relay-Scheduling", "enabled")
	}
	w.WriteHeader(http.StatusOK)
}
// Minimal pull-fallback endpoint. For now, this returns 204 No Content to signal
// no available assignments. A future Redis-backed queue can populate claims.
type jobsClaimReq struct {
    ProviderID string `json:"provider_id"`
    Max        int    `json:"max,omitempty"`
}
type jobsClaimResp struct {
    // Reuse dispatch contract fields when assignments are available.
    Assignments []types.ScheduleChatResponse `json:"assignments"`
}

func (s *Server) jobsClaim(w http.ResponseWriter, r *http.Request) {
    var req jobsClaimReq
    if !s.decode(w, r, &req) {
        w.WriteHeader(http.StatusNoContent)
        return
    }
    if req.Max <= 0 { req.Max = 1 }
    // No queue yet; reply empty set
    w.WriteHeader(http.StatusNoContent)
}
