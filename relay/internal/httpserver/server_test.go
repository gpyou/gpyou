package httpserver

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/gpyou/relay/internal/auth"
	"github.com/gpyou/relay/internal/config"
	"github.com/gpyou/relay/internal/leases"
	"github.com/gpyou/relay/internal/registry"
	"github.com/gpyou/relay/internal/scheduler"
	"github.com/gpyou/relay/internal/studio"
	"github.com/gpyou/relay/internal/types"
)

type logHandler struct {
	records []slog.Record
}

func (h *logHandler) Enabled(_ context.Context, level slog.Level) bool { return true }

func (h *logHandler) Handle(_ context.Context, r slog.Record) error {
	h.records = append(h.records, r)
	return nil
}

func (h *logHandler) WithAttrs(attrs []slog.Attr) slog.Handler { return h }

func (h *logHandler) WithGroup(name string) slog.Handler { return h }

func TestDecodeBodyTooLarge(t *testing.T) {
	s := &Server{}
	payload := `{"data":"` + strings.Repeat("a", 1<<20) + `"}`
	req := httptest.NewRequest("POST", "/", strings.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	var dst struct {
		Data string `json:"data"`
	}
	if s.decode(w, req, &dst) {
		t.Fatal("expected decode to fail")
	}
	if w.Result().StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected %d got %d", http.StatusRequestEntityTooLarge, w.Result().StatusCode)
	}
}

func TestDecodeUnknownField(t *testing.T) {
	s := &Server{}
	req := httptest.NewRequest("POST", "/", strings.NewReader(`{"known":"ok","extra":1}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	var dst struct {
		Known string `json:"known"`
	}
	if s.decode(w, req, &dst) {
		t.Fatal("expected decode to fail")
	}
	if w.Result().StatusCode != http.StatusBadRequest {
		t.Fatalf("expected %d got %d", http.StatusBadRequest, w.Result().StatusCode)
	}
}

type failResp struct{}

func (failResp) MarshalJSON() ([]byte, error) { return nil, errors.New("boom") }

func TestWriteEncodeError(t *testing.T) {
	lh := &logHandler{}
	s := &Server{log: slog.New(lh)}
	w := httptest.NewRecorder()
	s.write(w, http.StatusTeapot, failResp{})
	if w.Result().StatusCode != http.StatusTeapot {
		t.Fatalf("expected %d got %d", http.StatusTeapot, w.Result().StatusCode)
	}
	if len(lh.records) != 1 {
		t.Fatalf("expected 1 log record got %d", len(lh.records))
	}
	if lh.records[0].Level != slog.LevelWarn {
		t.Fatalf("expected warn level got %v", lh.records[0].Level)
	}
}

func TestProviderHeartbeat(t *testing.T) {
	reg := registry.NewRegistry(slog.New(slog.NewTextHandler(io.Discard, nil)), time.Minute)
	defer reg.Close()
	s := &Server{reg: reg, pkey: auth.NewProviderKeyAuthFromEnv()}
	req := httptest.NewRequest("POST", "/v1/provider/heartbeat", strings.NewReader(`{"provider_id":"p1","provider_url":"http://p1","max_concurrency":1}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	s.providerHeartbeat(w, req)
	if w.Result().StatusCode != http.StatusNoContent {
		t.Fatalf("expected %d got %d", http.StatusNoContent, w.Result().StatusCode)
	}
	if reg.Size() != 1 {
		t.Fatalf("expected registry size 1 got %d", reg.Size())
	}
}

func TestProviderHeartbeatInvalidURL(t *testing.T) {
	reg := registry.NewRegistry(slog.New(slog.NewTextHandler(io.Discard, nil)), time.Minute)
	defer reg.Close()
	s := &Server{reg: reg, pkey: auth.NewProviderKeyAuthFromEnv()}
	req := httptest.NewRequest("POST", "/v1/provider/heartbeat", strings.NewReader(`{"provider_id":"p1","provider_url":"ftp://p1"}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	s.providerHeartbeat(w, req)
	if w.Result().StatusCode != http.StatusBadRequest {
		t.Fatalf("expected %d got %d", http.StatusBadRequest, w.Result().StatusCode)
	}
	if reg.Size() != 0 {
		t.Fatalf("expected registry empty got %d", reg.Size())
	}
}

func TestJobsReleaseUsesDecisionID(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	reg := registry.NewRegistry(logger, time.Minute)
	defer reg.Close()
	ls := leases.NewStore(time.Minute)
	defer ls.Close()
	sch := scheduler.NewScheduler(logger, reg, ls, config.ScoreWeights{}, "", false, 0)

	reg.Upsert(types.Heartbeat{ProviderID: "p1", ProviderURL: "http://p1", MaxConcurrency: 1})
	reg.IncUse("p1")

	s := &Server{reg: reg, sch: sch, ls: ls, pkey: auth.NewProviderKeyAuthFromEnv()}

	body := `{"provider_id":"p1","ok":true,"latency_ms":100}`
	req := httptest.NewRequest("POST", "/v1/decisions/dec1/finish", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rc := chi.NewRouteContext()
	rc.URLParams.Add("id", "dec1")
	req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rc))

	w := httptest.NewRecorder()
	s.jobsRelease(w, req)
	if w.Result().StatusCode != http.StatusNoContent {
		t.Fatalf("expected %d got %d", http.StatusNoContent, w.Result().StatusCode)
	}
	p := reg.Snapshot()["p1"]
	if p.InUse != 0 {
		t.Fatalf("expected InUse 0 got %d", p.InUse)
	}
}

func TestStudioProgressAuthorized(t *testing.T) {
	t.Setenv("RELAY_PROVIDER_KEYS", "prov-123=secret")

	ls := leases.NewStore(time.Minute)
	t.Cleanup(ls.Close)
	lease, err := ls.New("job-1", "prov-123")
	if err != nil {
		t.Fatalf("failed to create lease: %v", err)
	}

	var forwarded atomic.Bool
	gw := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("expected POST got %s", r.Method)
		}
		wantPath := "/internal/gateway/studio/" + lease.LeaseID + "/progress"
		if r.URL.Path != wantPath {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		forwarded.Store(true)
		w.WriteHeader(http.StatusAccepted)
	}))
	defer gw.Close()

	s := &Server{
		cfg:  config.Config{GatewayBaseURL: gw.URL},
		ls:   ls,
		pkey: auth.NewProviderKeyAuthFromEnv(),
		prog: studio.NewProgressDebouncer(),
	}

	body := `{"pct":0.5}`
	req := httptest.NewRequest(http.MethodPost, "/v1/studio/leases/"+lease.LeaseID+"/progress", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Provider-Key", "secret")
	rc := chi.NewRouteContext()
	rc.URLParams.Add("lease_id", lease.LeaseID)
	req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rc))

	w := httptest.NewRecorder()
	s.studioProgress(w, req)

	if status := w.Result().StatusCode; status != http.StatusAccepted {
		t.Fatalf("expected status %d got %d", http.StatusAccepted, status)
	}
	if !forwarded.Load() {
		t.Fatal("expected request to be forwarded")
	}
}

func TestStudioProgressUnauthorized(t *testing.T) {
	t.Setenv("RELAY_PROVIDER_KEYS", "prov-123=secret")

	ls := leases.NewStore(time.Minute)
	t.Cleanup(ls.Close)
	lease, err := ls.New("job-1", "prov-123")
	if err != nil {
		t.Fatalf("failed to create lease: %v", err)
	}

	var forwarded atomic.Bool
	gw := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		forwarded.Store(true)
		w.WriteHeader(http.StatusAccepted)
	}))
	defer gw.Close()

	s := &Server{
		cfg:  config.Config{GatewayBaseURL: gw.URL},
		ls:   ls,
		pkey: auth.NewProviderKeyAuthFromEnv(),
		prog: studio.NewProgressDebouncer(),
	}

	req := httptest.NewRequest(http.MethodPost, "/v1/studio/leases/"+lease.LeaseID+"/progress", strings.NewReader(`{"pct":0.1}`))
	req.Header.Set("Content-Type", "application/json")
	rc := chi.NewRouteContext()
	rc.URLParams.Add("lease_id", lease.LeaseID)
	req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rc))

	w := httptest.NewRecorder()
	s.studioProgress(w, req)

	if status := w.Result().StatusCode; status != http.StatusUnauthorized {
		t.Fatalf("expected status %d got %d", http.StatusUnauthorized, status)
	}
	if forwarded.Load() {
		t.Fatal("did not expect request to be forwarded")
	}
}

func TestStudioProgressForbiddenLeaseMismatch(t *testing.T) {
	t.Setenv("RELAY_PROVIDER_KEYS", "prov-123=secret,prov-456=other")

	ls := leases.NewStore(time.Minute)
	t.Cleanup(ls.Close)
	lease, err := ls.New("job-1", "prov-123")
	if err != nil {
		t.Fatalf("failed to create lease: %v", err)
	}

	var forwarded atomic.Bool
	gw := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		forwarded.Store(true)
		w.WriteHeader(http.StatusAccepted)
	}))
	defer gw.Close()

	s := &Server{
		cfg:  config.Config{GatewayBaseURL: gw.URL},
		ls:   ls,
		pkey: auth.NewProviderKeyAuthFromEnv(),
		prog: studio.NewProgressDebouncer(),
	}

	req := httptest.NewRequest(http.MethodPost, "/v1/studio/leases/"+lease.LeaseID+"/progress", strings.NewReader(`{"pct":0.1}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Provider-Key", "other")
	rc := chi.NewRouteContext()
	rc.URLParams.Add("lease_id", lease.LeaseID)
	req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rc))

	w := httptest.NewRecorder()
	s.studioProgress(w, req)

	if status := w.Result().StatusCode; status != http.StatusForbidden {
		t.Fatalf("expected status %d got %d", http.StatusForbidden, status)
	}
	if forwarded.Load() {
		t.Fatal("did not expect request to be forwarded")
	}
}
