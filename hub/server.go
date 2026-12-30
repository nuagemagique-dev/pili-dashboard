package main

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
)

// Session limits. A super admin can open every restaurant, so theirs are shorter.
const (
	idleLimit       = 30 * 24 * time.Hour
	absoluteLimit   = 180 * 24 * time.Hour
	superIdleLimit  = 12 * time.Hour
	superLimit      = 7 * 24 * time.Hour
	stageLimit      = 15 * time.Minute // to finish signing in
	editLimit       = 30 * time.Minute // a super admin changing a restaurant
	challengeLimit  = 10 * time.Minute
	requestTokenTTL = 2 * time.Minute
)

// Hub is the server of app.getpili.be.
type Hub struct {
	cfg    *Config
	store  *Store
	mail   Mailer
	http   *http.Client
	now    func() time.Time
	limits limiter

	summaries sync.Map // slug -> *Summary: the last answer of each restaurant

	liveRetry time.Duration // first wait before the live connection is tried again
	liveCheck time.Duration // how often an open live stream checks that the session still holds
	mails     sync.WaitGroup

	stopping   context.Context //nolint:containedctx // ends the live streams when the server stops
	endStreams context.CancelFunc
}

func newHub(cfg *Config, store *Store, mail Mailer) *Hub {
	stopping, endStreams := context.WithCancel(context.Background())
	return &Hub{
		stopping: stopping, endStreams: endStreams,
		cfg: cfg, store: store, mail: mail, now: time.Now, liveRetry: time.Second, liveCheck: 20 * time.Second,
		// No redirects: a token must only reach the address in the list.
		http: &http.Client{
			Timeout:       60 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}
}

func (h *Hub) restaurant(slug string) (Restaurant, bool) {
	i := slices.IndexFunc(h.cfg.Restaurants, func(r Restaurant) bool { return r.Slug == slug })
	if i < 0 {
		return Restaurant{}, false
	}
	return h.cfg.Restaurants[i], true
}

// handler builds the routes. Everything that changes something is refused when it comes from another
// site, other getpili.be addresses included.
func (h *Hub) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) })

	mux.HandleFunc("POST /api/signin", h.signIn)
	mux.HandleFunc("POST /api/signin/code", h.signInCode)
	mux.HandleFunc("POST /api/signin/totp", h.signInTOTP)
	mux.HandleFunc("POST /api/signout", h.signOut)
	mux.HandleFunc("GET /api/me", h.me)
	mux.HandleFunc("PATCH /api/me", h.full(h.changeMe))
	mux.HandleFunc("POST /api/totp", h.totpSetup)
	mux.HandleFunc("POST /api/totp/confirm", h.totpConfirm)
	mux.HandleFunc("DELETE /api/totp", h.full(h.totpRemove))

	mux.HandleFunc("GET /api/restaurants/{slug}/summary", h.full(h.summary))

	mux.HandleFunc("GET /api/people", h.super(h.people))
	mux.HandleFunc("POST /api/people", h.super(h.invite))
	mux.HandleFunc("PATCH /api/people/{id}", h.super(h.changePerson))
	mux.HandleFunc("DELETE /api/people/{id}", h.super(h.removePerson))
	mux.HandleFunc("DELETE /api/people/{id}/totp", h.super(h.resetTOTP))
	mux.HandleFunc("GET /api/journal", h.super(h.readJournal))
	mux.HandleFunc("PUT /api/edit/{slug}", h.super(h.startEdit))
	mux.HandleFunc("DELETE /api/edit", h.super(h.stopEdit))

	mux.HandleFunc("POST /r/{slug}/api/v1/graphql", h.full(h.proxyGraphQL))
	mux.HandleFunc("POST /r/{slug}/api/v1/images/preview", h.full(h.proxyImagePreview))
	mux.HandleFunc("GET /r/{slug}/api/v1/orders/{id}/invoice", h.full(h.proxyInvoice))
	mux.HandleFunc("GET /r/{slug}/live", h.full(h.live))

	mux.HandleFunc("/api/", func(w http.ResponseWriter, _ *http.Request) { fail(w, http.StatusNotFound, "not_found") })
	mux.Handle("/", h.web())

	return h.headers(http.NewCrossOriginProtection().Handler(mux))
}

func (h *Hub) headers(next http.Handler) http.Handler {
	images := map[string]bool{}
	for _, r := range h.cfg.Restaurants {
		images[originOf(r.URLs.Images)] = true
	}
	hosts := make([]string, 0, len(images))
	for origin := range images {
		hosts = append(hosts, origin)
	}
	slices.Sort(hosts)
	csp := "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; manifest-src 'self'; " +
		"img-src 'self' data: blob: " + strings.Join(hosts, " ") + "; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		head := w.Header()
		head.Set("Content-Security-Policy", csp)
		head.Set("X-Content-Type-Options", "nosniff")
		head.Set("Referrer-Policy", "same-origin")
		head.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		head.Set("Cross-Origin-Opener-Policy", "same-origin")
		if !h.cfg.InsecureHTTP {
			head.Set("Strict-Transport-Security", "max-age=63072000")
		}
		if strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.URL.Path, "/r/") {
			head.Set("Cache-Control", "no-store")
		}
		next.ServeHTTP(w, r)
	})
}

type (
	sessionHandler func(http.ResponseWriter, *http.Request, *Session)
)

// cookieName keeps the __Host- prefix wherever cookies can be secure: no other getpili.be address can then set it.
func (h *Hub) cookieName(name string) string {
	if h.cfg.InsecureHTTP {
		return name
	}
	return "__Host-" + name
}

func (h *Hub) setCookie(w http.ResponseWriter, name, value string, life time.Duration) {
	c := &http.Cookie{
		Name: h.cookieName(name), Value: value, Path: "/", MaxAge: int(life.Seconds()),
		HttpOnly: true, Secure: !h.cfg.InsecureHTTP, SameSite: http.SameSiteStrictMode,
	}
	if value == "" {
		c.MaxAge = -1
	}
	http.SetCookie(w, c)
}

const (
	sessionCookie   = "pili_session"
	challengeCookie = "pili_signin"
)

// session returns the session of the request, whatever its stage, or errNotFound.
func (h *Hub) session(r *http.Request) (*Session, error) {
	c, err := r.Cookie(h.cookieName(sessionCookie))
	if err != nil || c.Value == "" {
		return nil, errNotFound
	}
	return h.checkSession(r.Context(), hashID(c.Value))
}

func (h *Hub) checkSession(ctx context.Context, hash string) (*Session, error) {
	se, err := h.store.sessionByHash(ctx, hash)
	if err != nil {
		return nil, err
	}
	now := h.now()
	idle, absolute := idleLimit, absoluteLimit
	if se.Account.Super {
		idle, absolute = superIdleLimit, superLimit
	}
	if se.Stage != stageFull {
		idle, absolute = stageLimit, stageLimit
	}
	// Someone made super admin since they signed in must show the second factor first.
	if now.Sub(time.Unix(se.SeenAt, 0)) > idle || now.Sub(time.Unix(se.CreatedAt, 0)) > absolute ||
		(se.Stage == stageFull && se.Account.Super && !se.Account.TOTP) {
		if err := h.store.endSession(ctx, se.ID); err != nil {
			return nil, err
		}
		return nil, errNotFound
	}
	return se, nil
}

// full lets a request through when the person is signed in completely.
func (h *Hub) full(next sessionHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		se, err := h.session(r)
		switch {
		case errors.Is(err, errNotFound) || (err == nil && se.Stage != stageFull):
			fail(w, http.StatusUnauthorized, "signed_out")
			return
		case err != nil:
			h.broken(w, r, err)
			return
		}
		if h.now().Sub(time.Unix(se.SeenAt, 0)) > time.Minute {
			if err := h.store.touch(r.Context(), se, h.now()); err != nil {
				h.broken(w, r, err)
				return
			}
		}
		next(w, r, se)
	}
}

func (h *Hub) super(next sessionHandler) http.HandlerFunc {
	return h.full(func(w http.ResponseWriter, r *http.Request, se *Session) {
		if !se.Account.Super {
			fail(w, http.StatusForbidden, "forbidden")
			return
		}
		next(w, r, se)
	})
}

// access is the one check that decides whether a session may open a restaurant, and change it. A super
// admin reads every restaurant, and changes only the one they chose to, for a limited time.
func (h *Hub) access(se *Session, slug string) (r Restaurant, write, ok bool) {
	r, known := h.restaurant(slug)
	switch {
	case !known:
		return Restaurant{}, false, false
	case se.Account.Super:
		return r, se.Edit == slug && h.now().Unix() < se.EditUntil, true
	case slices.Contains(se.Account.Restaurants, slug):
		return r, true, true
	}
	return Restaurant{}, false, false
}

func (h *Hub) token(se *Session, slug string, life time.Duration) (string, error) {
	return signToken(h.cfg.SigningKey, slug, se.Account, h.now(), life)
}

func (h *Hub) journal(r *http.Request, who, action, restaurant, target string) error {
	return h.store.log(r.Context(), JournalEntry{
		At: h.now().Unix(), Who: who, Action: action, Restaurant: restaurant, Target: target, IP: h.clientIP(r),
	})
}

// clientIP reads the address the tunnel reports; the header is trusted because nothing else reaches this server.
func (h *Hub) clientIP(r *http.Request) string {
	if h.cfg.IPHeader != "" {
		if ip := net.ParseIP(strings.TrimSpace(r.Header.Get(h.cfg.IPHeader))); ip != nil {
			return ip.String()
		}
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	return host
}

func (h *Hub) broken(w http.ResponseWriter, r *http.Request, err error) {
	if r.Context().Err() == nil {
		slog.Error("request failed", "path", r.URL.Path, "error", err)
	}
	fail(w, http.StatusInternalServerError, "server_error")
}

func reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, status int, code string) {
	reply(w, status, map[string]string{"error": code})
}

// read decodes a small JSON body; it answers the request itself when it cannot.
func read[T any](w http.ResponseWriter, r *http.Request) (T, bool) {
	var v T
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
	d.DisallowUnknownFields()
	if err := d.Decode(&v); err != nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return v, false
	}
	return v, true
}

// limiter counts events per key in fixed windows, in memory.
type limiter struct {
	mu   sync.Mutex
	seen map[string]*window
}

type window struct {
	count int
	until time.Time
}

func (l *limiter) allow(key string, limit int, per time.Duration, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.seen == nil {
		l.seen = map[string]*window{}
	}
	if len(l.seen) > 10_000 {
		for k, w := range l.seen {
			if now.After(w.until) {
				delete(l.seen, k)
			}
		}
	}
	w := l.seen[key]
	if w == nil || now.After(w.until) {
		w = &window{until: now.Add(per)}
		l.seen[key] = w
	}
	w.count++
	return w.count <= limit
}
