package httpserver

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/gpyou/relay/internal/auth"
	"github.com/gpyou/relay/internal/config"
	"github.com/gpyou/relay/internal/leases"
	"github.com/gpyou/relay/internal/registry"
	"github.com/gpyou/relay/internal/scheduler"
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
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	reg := registry.NewRegistry(logger, time.Minute)
	defer reg.Close()
	pkey := auth.NewProviderKeyAuthFromEnv()
	pkey.SetAllowAnonymousProviders(true)
	s := &Server{log: logger, reg: reg, pkey: pkey}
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

func TestProviderHeartbeatUnauthorizedByDefault(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	reg := registry.NewRegistry(logger, time.Minute)
	defer reg.Close()
	s := &Server{log: logger, reg: reg, pkey: auth.NewProviderKeyAuthFromEnv()}
	req := httptest.NewRequest("POST", "/v1/provider/heartbeat", strings.NewReader(`{"provider_id":"p1","provider_url":"http://p1","max_concurrency":1}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	s.providerHeartbeat(w, req)
	if w.Result().StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected %d got %d", http.StatusUnauthorized, w.Result().StatusCode)
	}
}

func TestProviderHeartbeatInvalidURL(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	reg := registry.NewRegistry(logger, time.Minute)
	defer reg.Close()
	pkey := auth.NewProviderKeyAuthFromEnv()
	pkey.SetAllowAnonymousProviders(true)
	s := &Server{log: logger, reg: reg, pkey: pkey}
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

	pkey := auth.NewProviderKeyAuthFromEnv()
	pkey.SetAllowAnonymousProviders(true)
	s := &Server{log: logger, reg: reg, sch: sch, ls: ls, pkey: pkey}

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

func TestProviderWSUnauthorizedByDefault(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	s := &Server{log: logger, pkey: auth.NewProviderKeyAuthFromEnv()}
	req := httptest.NewRequest("GET", "/v1/provider/ws?id=p1", nil)
	w := httptest.NewRecorder()
	s.providerWS(w, req)
	if w.Result().StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected %d got %d", http.StatusUnauthorized, w.Result().StatusCode)
	}
}

func TestJobsClaimAuthorization(t *testing.T) {
	t.Run("unauthorized", func(t *testing.T) {
		logger := slog.New(slog.NewTextHandler(io.Discard, nil))
		s := &Server{log: logger, pkey: auth.NewProviderKeyAuthFromEnv()}
		req := httptest.NewRequest("POST", "/v1/jobs/claim", strings.NewReader(`{"provider_id":"p1"}`))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		s.jobsClaim(w, req)
		if w.Result().StatusCode != http.StatusUnauthorized {
			t.Fatalf("expected %d got %d", http.StatusUnauthorized, w.Result().StatusCode)
		}
	})

	t.Run("allow anonymous", func(t *testing.T) {
		pkey := auth.NewProviderKeyAuthFromEnv()
		pkey.SetAllowAnonymousProviders(true)
		logger := slog.New(slog.NewTextHandler(io.Discard, nil))
		s := &Server{log: logger, pkey: pkey}
		req := httptest.NewRequest("POST", "/v1/jobs/claim", strings.NewReader(`{"provider_id":"p1"}`))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		s.jobsClaim(w, req)
		if w.Result().StatusCode != http.StatusNoContent {
			t.Fatalf("expected %d got %d", http.StatusNoContent, w.Result().StatusCode)
		}
	})
}
