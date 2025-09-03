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
    "sync/atomic"
    "strings"
    "time"

	"github.com/go-chi/chi/v5"
	"github.com/gpyou/relay/internal/auth"
	"github.com/gpyou/relay/internal/config"
	"github.com/gpyou/relay/internal/leases"
	"github.com/gpyou/relay/internal/metrics"
	"github.com/gpyou/relay/internal/registry"
	"github.com/gpyou/relay/internal/scheduler"
	"github.com/gpyou/relay/internal/types"
	"github.com/prometheus/client_golang/prometheus/promhttp"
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
}

func New(log *slog.Logger, cfg config.Config, reg registry.Store, sch *scheduler.Scheduler, ls leases.StoreIface) *Server {
    s := &Server{
        log:  log,
        cfg:  cfg,
        reg:  reg,
        sch:  sch,
        ls:   ls,
        pkey: auth.NewProviderKeyAuthFromEnv(),
    }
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
	r.Post("/v1/jobs/assign", s.jobsAssign)
	r.Post("/v1/jobs/release", s.jobsRelease)

	// Back-compat aliases used by current Gateway
	r.Post("/v1/schedule/chat", s.scheduleChat)
	r.Post("/v1/decisions/{id}/finish", s.jobsRelease)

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
	w.WriteHeader(http.StatusNoContent)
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
