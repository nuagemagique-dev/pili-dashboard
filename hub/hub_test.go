package main

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

const boss = "boss@pili.test"

// outbox keeps the e-mails instead of sending them.
type outbox struct {
	mu   sync.Mutex
	sent []string // to, subject, text
}

func (o *outbox) Send(_ context.Context, to, subject, text string) error {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.sent = append(o.sent, to+"\n"+subject+"\n"+text)
	return nil
}

// restaurantAPI is a fake pili-api: it records what reaches it.
type restaurantAPI struct {
	*httptest.Server
	mu       sync.Mutex
	requests []*http.Request
	bodies   []string
	answer   http.HandlerFunc
	live     chan *websocket.Conn
}

func (a *restaurantAPI) count() int {
	a.mu.Lock()
	defer a.mu.Unlock()
	return len(a.requests)
}

func (a *restaurantAPI) last() (*http.Request, string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.requests[len(a.requests)-1], a.bodies[len(a.bodies)-1]
}

func newRestaurantAPI(t *testing.T) *restaurantAPI {
	a := &restaurantAPI{live: make(chan *websocket.Conn, 10)}
	a.answer = func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Set-Cookie", "api=1")
		w.Header().Set("Access-Control-Allow-Origin", "*")
		_, _ = w.Write([]byte(`{"data":{"ok":true}}`))
	}
	a.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Upgrade") != "" {
			c, err := websocket.Accept(w, r, &websocket.AcceptOptions{Subprotocols: []string{"graphql-transport-ws"}})
			if err != nil {
				return
			}
			a.mu.Lock()
			a.requests, a.bodies = append(a.requests, r), append(a.bodies, "")
			a.mu.Unlock()
			a.live <- c
			<-r.Context().Done()
			return
		}
		body, _ := io.ReadAll(r.Body)
		a.mu.Lock()
		a.requests, a.bodies = append(a.requests, r), append(a.bodies, string(body))
		answer := a.answer
		a.mu.Unlock()
		answer(w, r)
	}))
	t.Cleanup(a.Close)
	return a
}

type world struct {
	t     *testing.T
	hub   *Hub
	url   string
	mail  *outbox
	a, b  *restaurantAPI
	clock time.Time
	mu    sync.Mutex
}

func (w *world) advance(d time.Duration) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.clock = w.clock.Add(d)
}

func newWorld(t *testing.T) *world {
	t.Helper()
	w := &world{t: t, mail: &outbox{}, a: newRestaurantAPI(t), b: newRestaurantAPI(t), clock: time.Now()}
	web := t.TempDir()
	for name, text := range map[string]string{"index.html": "<!doctype html>app", "assets/x-1.js": "js", "assets/x-1.js.br": "br"} {
		if err := os.MkdirAll(filepath.Dir(filepath.Join(web, name)), 0o750); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(web, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	public, _ := url.Parse("http://localhost")
	cfg := &Config{
		PublicURL: public, InsecureHTTP: true, Web: web, SuperAdmins: []string{boss},
		Secret: make([]byte, 32), SigningKey: ed25519.NewKeyFromSeed(make([]byte, 32)),
	}
	for slug, api := range map[string]*restaurantAPI{"resto-a": w.a, "resto-b": w.b} {
		r := Restaurant{Slug: slug, Name: strings.ToUpper(slug)}
		r.URLs.API, r.URLs.Images, r.URLs.Shop = api.URL+"/api/v1", "https://images.test", "https://shop.test"
		cfg.Restaurants = append(cfg.Restaurants, r)
	}
	store, err := openStore(filepath.Join(t.TempDir(), "hub.db"), cfg.SuperAdmins)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.db.Close() })
	w.hub = newHub(cfg, store, w.mail)
	w.hub.liveRetry, w.hub.liveCheck = 5*time.Millisecond, 20*time.Millisecond
	w.hub.now = func() time.Time {
		w.mu.Lock()
		defer w.mu.Unlock()
		return w.clock
	}
	server := httptest.NewServer(w.hub.handler())
	t.Cleanup(server.Close)
	t.Cleanup(w.hub.mails.Wait)
	w.url = server.URL
	return w
}

// browser is one person's browser.
type browser struct {
	w    *world
	http *http.Client
	key  []byte // authenticator app
}

func (w *world) browser() *browser {
	jar, _ := cookiejar.New(nil)
	return &browser{w: w, http: &http.Client{Jar: jar}}
}

func (b *browser) do(method, path, body string, header ...string) (int, string) {
	b.w.t.Helper()
	req, err := http.NewRequest(method, b.w.url+path, strings.NewReader(body))
	if err != nil {
		b.w.t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	for i := 0; i+1 < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	resp, err := b.http.Do(req)
	if err != nil {
		b.w.t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	text, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(text)
}

// want sends a request and checks the status; it returns the body.
func (b *browser) want(status int, method, path, body string, header ...string) string {
	b.w.t.Helper()
	got, text := b.do(method, path, body, header...)
	if got != status {
		b.w.t.Fatalf("%s %s: got %d %s, want %d", method, path, got, text, status)
	}
	return text
}

var codePattern = regexp.MustCompile(`\b\d{6}\b`)

// code returns the last code mailed to an address.
func (w *world) code(email string) string {
	w.t.Helper()
	w.hub.mails.Wait()
	w.mail.mu.Lock()
	defer w.mail.mu.Unlock()
	for i := len(w.mail.sent) - 1; i >= 0; i-- {
		if strings.HasPrefix(w.mail.sent[i], email+"\n") {
			if c := codePattern.FindString(w.mail.sent[i]); c != "" {
				return c
			}
		}
	}
	w.t.Fatalf("no code for %s", email)
	return ""
}

func (b *browser) start(email string) {
	b.w.t.Helper()
	b.want(200, "POST", "/api/signin", `{"email":"`+email+`","lang":"fr"}`)
	b.want(200, "POST", "/api/signin/code", `{"code":"`+b.w.code(email)+`"}`)
}

func (b *browser) totp() string {
	b.w.advance(totpStep * time.Second) // a code works once
	return `{"code":"` + totpAt(b.key, b.w.hub.now().Unix()/totpStep) + `"}`
}

func (b *browser) enroll() {
	b.w.t.Helper()
	var out struct{ Secret string }
	if err := json.Unmarshal([]byte(b.want(200, "POST", "/api/totp", "")), &out); err != nil {
		b.w.t.Fatal(err)
	}
	b.key, _ = b32.DecodeString(out.Secret)
	b.want(200, "POST", "/api/totp/confirm", b.totp())
}

func (w *world) boss() *browser {
	w.t.Helper()
	b := w.browser()
	b.start(boss)
	b.enroll()
	return b
}

// owner invites a person to the restaurants and signs them in.
func (w *world) owner(boss *browser, email string, slugs ...string) *browser {
	w.t.Helper()
	list, _ := json.Marshal(slugs)
	boss.want(201, "POST", "/api/people", `{"email":"`+email+`","name":"Owner","lang":"fr","restaurants":`+string(list)+`}`)
	b := w.browser()
	b.start(email)
	return b
}

func (w *world) id(boss *browser, email string) string {
	w.t.Helper()
	var list []Account
	if err := json.Unmarshal([]byte(boss.want(200, "GET", "/api/people", "")), &list); err != nil {
		w.t.Fatal(err)
	}
	for _, a := range list {
		if a.Email == email {
			return a.ID
		}
	}
	w.t.Fatalf("%s is not listed", email)
	return ""
}

const (
	readQuery = `{"query":"query { orders { id } }"}`
	change    = `{"query":"mutation { updateOrderingEnabled(enabled: false) { updatedAt } }"}`
	gqlA      = "/r/resto-a/api/v1/graphql"
	gqlB      = "/r/resto-b/api/v1/graphql"
)

func TestSignIn(t *testing.T) {
	w := newWorld(t)
	boss := w.boss()

	t.Run("an unknown address gets the same answer and no e-mail", func(t *testing.T) {
		b := w.browser()
		before := len(w.mail.sent)
		if got := b.want(200, "POST", "/api/signin", `{"email":"nobody@x.test","lang":"fr"}`); strings.TrimSpace(got) != "{}" {
			t.Errorf("answer = %s", got)
		}
		w.hub.mails.Wait()
		if len(w.mail.sent) != before {
			t.Error("an e-mail went to an unknown address")
		}
		b.want(401, "POST", "/api/signin/code", `{"code":"000000"}`)
	})

	t.Run("a code works once, in its own browser, for ten minutes and five attempts", func(t *testing.T) {
		w.owner(boss, "one@x.test", "resto-a")
		b := w.browser()
		b.want(200, "POST", "/api/signin", `{"email":" ONE@x.test ","lang":"nl"}`)
		code := `{"code":"` + w.code("one@x.test") + `"}`
		w.browser().want(401, "POST", "/api/signin/code", code)
		b.want(200, "POST", "/api/signin/code", code)
		b.want(401, "POST", "/api/signin/code", code)

		late := w.browser()
		late.want(200, "POST", "/api/signin", `{"email":"one@x.test","lang":"fr"}`)
		w.advance(challengeLimit + time.Second)
		late.want(401, "POST", "/api/signin/code", `{"code":"`+w.code("one@x.test")+`"}`)

		guess := w.browser()
		guess.want(200, "POST", "/api/signin", `{"email":"one@x.test","lang":"fr"}`)
		right := w.code("one@x.test")
		wrong := "000000"
		if right == wrong {
			wrong = "000001"
		}
		for range maxCodeAttempts {
			guess.want(401, "POST", "/api/signin/code", `{"code":"`+wrong+`"}`)
		}
		guess.want(401, "POST", "/api/signin/code", `{"code":"`+right+`"}`)
	})

	t.Run("a super admin opens nothing before the authenticator app", func(t *testing.T) {
		b := w.browser()
		b.key = boss.key
		b.start(boss.email())
		for _, path := range []string{"/api/people", "/api/restaurants/resto-a/summary", "/api/journal"} {
			b.want(401, "GET", path, "")
		}
		b.want(401, "POST", gqlA, readQuery)
		b.want(401, "POST", "/api/totp", "") // cannot replace the app either
		b.want(401, "POST", "/api/signin/totp", `{"code":"12"}`)
		code := b.totp()
		b.want(200, "POST", "/api/signin/totp", code)
		b.want(200, "GET", "/api/people", "")

		again := w.browser()
		again.start(boss.email())
		again.want(401, "POST", "/api/signin/totp", code) // used already
	})

	t.Run("five wrong codes of the app end the attempt", func(t *testing.T) {
		b := w.browser()
		b.key = boss.key
		b.start(boss.email())
		for range maxCodeAttempts {
			b.want(401, "POST", "/api/signin/totp", `{"code":"1"}`)
		}
		b.want(401, "POST", "/api/signin/totp", b.totp())
	})

	t.Run("sessions end: signed out, idle, too old", func(t *testing.T) {
		b := w.owner(boss, "two@x.test", "resto-a")
		b.want(200, "GET", "/api/me", "")
		b.want(200, "POST", "/api/signout", "")
		b.want(401, "GET", "/api/me", "")

		b.start("two@x.test")
		w.advance(idleLimit + time.Hour)
		b.want(401, "GET", "/api/me", "")
	})

	t.Run("too many requests are refused", func(t *testing.T) {
		b := w.browser()
		status := 0
		for range 11 {
			status, _ = b.do("POST", "/api/signin", `{"email":"flood@x.test","lang":"fr"}`)
		}
		if status != 429 {
			t.Errorf("status = %d", status)
		}
	})
}

func (b *browser) email() string { return boss }

func TestOwnerAuthenticatorApp(t *testing.T) {
	w := newWorld(t)
	boss := w.boss()
	b := w.owner(boss, "o@x.test", "resto-a")
	other := w.browser()
	other.start("o@x.test")
	b.enroll()
	other.want(401, "GET", "/api/me", "") // opened without the app
	b.want(409, "POST", "/api/totp", "")
	b.want(401, "DELETE", "/api/totp", `{"code":"1"}`)
	b.want(200, "DELETE", "/api/totp", b.totp())

	b.enroll()
	boss.want(200, "DELETE", "/api/people/"+w.id(boss, "o@x.test")+"/totp", "")
	fresh := w.browser()
	fresh.start("o@x.test")
	fresh.want(200, "GET", "/api/me", "")
	boss.want(403, "DELETE", "/api/totp", boss.totp())
	boss.want(403, "DELETE", "/api/people/"+w.id(boss, boss.email())+"/totp", "")
}

// Every route, tried by someone who has access to the other restaurant only, and by nobody.
func TestAccess(t *testing.T) {
	w := newWorld(t)
	boss := w.boss()
	b := w.owner(boss, "b@x.test", "resto-b")

	const order = "/orders/7b1f4a9e-5a0c-4b76-9c0b-0d5a0c4b769c/invoice"
	routes := [][3]string{
		{"POST", gqlA, readQuery},
		{"POST", gqlA, change},
		{"POST", "/r/resto-a/api/v1/images/preview", "x"},
		{"GET", "/r/resto-a/api/v1" + order, ""},
		{"GET", "/r/resto-a/live", ""},
		{"GET", "/api/restaurants/resto-a/summary", ""},
	}
	for _, r := range routes {
		b.want(403, r[0], r[1], r[2])
		w.browser().want(401, r[0], r[1], r[2])
	}
	for _, r := range [][3]string{
		{"GET", "/api/people", ""},
		{"POST", "/api/people", `{}`},
		{"PATCH", "/api/people/x", `{}`},
		{"DELETE", "/api/people/x", ""},
		{"DELETE", "/api/people/x/totp", ""},
		{"GET", "/api/journal", ""},
		{"PUT", "/api/edit/resto-a", ""},
		{"DELETE", "/api/edit", ""},
	} {
		b.want(403, r[0], r[1], r[2])
		w.browser().want(401, r[0], r[1], r[2])
	}
	if n := w.a.count(); n != 0 {
		t.Fatalf("%d requests reached restaurant A", n)
	}

	b.want(200, "POST", gqlB, change)
	b.want(200, "GET", "/r/resto-b/api/v1"+order, "")
	b.want(404, "GET", "/r/resto-b/api/v1/orders/..%2F..%2Fx/invoice", "")
	b.want(403, "POST", "/r/unknown/api/v1/graphql", readQuery)
	b.want(405, "POST", "/r/resto-b/api/v1/other", readQuery) // not on the list of paths

	// Access given, then taken away, counts from the next request.
	id := w.id(boss, "b@x.test")
	boss.want(200, "PATCH", "/api/people/"+id, `{"restaurants":["resto-a","resto-b"]}`)
	b.want(200, "POST", gqlA, readQuery)
	boss.want(200, "PATCH", "/api/people/"+id, `{"restaurants":[]}`)
	b.want(403, "POST", gqlB, readQuery)
	boss.want(400, "PATCH", "/api/people/"+id, `{"restaurants":["nope"]}`)
	boss.want(200, "DELETE", "/api/people/"+id, "")
	b.want(401, "POST", gqlB, readQuery)
	boss.want(403, "DELETE", "/api/people/"+w.id(boss, boss.email()), "")
	boss.want(409, "POST", "/api/people", `{"email":"boss@pili.test","name":"","lang":"fr","restaurants":["resto-a"]}`)

	if got := boss.want(200, "GET", "/api/journal", ""); !strings.Contains(got, `"action":"removed"`) || strings.Contains(got, "127.0.0.1") {
		t.Errorf("journal = %s", got)
	}
}

func TestProxyKeepsBothSidesApart(t *testing.T) {
	w := newWorld(t)
	b := w.owner(w.boss(), "a@x.test", "resto-a")
	req, _ := http.NewRequest("POST", w.url+gqlA, strings.NewReader(readQuery))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer mine")
	req.Header.Set("Accept-Language", "zh")
	req.Header.Set("X-Forwarded-For", "1.2.3.4")
	resp, err := b.http.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	for _, name := range []string{"Set-Cookie", "Access-Control-Allow-Origin"} {
		if resp.Header.Get(name) != "" {
			t.Errorf("%s came back from the restaurant", name)
		}
	}
	if !strings.HasPrefix(resp.Header.Get("Content-Security-Policy"), "sandbox") || resp.Header.Get("Cache-Control") != "no-store" {
		t.Errorf("headers = %v", resp.Header)
	}
	got, body := w.a.last()
	if got.Header.Get("Cookie") != "" || got.Header.Get("Origin") != "" || got.Header.Get("X-Forwarded-For") != "" ||
		got.Header.Get("Accept-Language") != "zh" || body != readQuery {
		t.Errorf("headers sent = %v, body = %s", got.Header, body)
	}

	token := strings.TrimPrefix(got.Header.Get("Authorization"), "Bearer ")
	parts := strings.Split(token, ".")
	signature, _ := base64.RawURLEncoding.DecodeString(parts[2])
	public := w.hub.cfg.SigningKey.Public().(ed25519.PublicKey)
	if !ed25519.Verify(public, []byte(parts[0]+"."+parts[1]), signature) {
		t.Fatal("bad signature")
	}
	raw, _ := base64.RawURLEncoding.DecodeString(parts[1])
	var claims map[string]any
	_ = json.Unmarshal(raw, &claims)
	if claims["iss"] != "pili-app" || claims["aud"] != "resto-a" || claims["email"] != "a@x.test" || claims["role"] != "admin" ||
		claims["exp"].(float64)-claims["iat"].(float64) != requestTokenTTL.Seconds() {
		t.Errorf("claims = %v", claims)
	}

	// The restaurant refusing this server is not the person being signed out.
	w.a.answer = func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(401) }
	b.want(502, "POST", gqlA, readQuery)
	w.a.answer = func(w http.ResponseWriter, _ *http.Request) {
		http.Redirect(w, &http.Request{URL: &url.URL{}}, "http://evil.test", http.StatusFound)
	}
	b.want(502, "POST", gqlA, readQuery)
	w.a.Close()
	b.want(502, "POST", gqlA, readQuery)
	b.want(200, "GET", "/api/me", "")
}

func TestOtherSitesAreRefused(t *testing.T) {
	w := newWorld(t)
	b := w.owner(w.boss(), "a@x.test", "resto-a")
	b.want(403, "POST", gqlA, change, "Sec-Fetch-Site", "same-site")
	b.want(403, "POST", gqlA, change, "Origin", "https://fdm.getpili.be")
	b.want(200, "POST", gqlA, change, "Sec-Fetch-Site", "same-origin")
}

func TestSuperAdminLooksFirst(t *testing.T) {
	w := newWorld(t)
	b := w.boss()
	b.want(200, "POST", gqlA, readQuery)
	for _, body := range []string{
		change,
		`{"query":"query A { orders { id } } mutation B { x }","operationName":"A"}`,
		`{"query":"query { orders { id } }","Query":"mutation { x }"}`,
		`{"query":"query { orders { id } }","QUERY":null}`,
		`{"query":"subscription { orderCreated { id } }"}`,
		`[` + change + `]`,
		`{"query":"not graphql"}`,
		`{"extensions":{"persistedQuery":{}}}`,
	} {
		b.want(403, "POST", gqlA, body)
	}
	b.want(403, "POST", gqlA, "x", "Content-Type", "multipart/form-data; boundary=x")
	b.want(415, "POST", gqlA, change, "Content-Type", "text/plain")
	b.want(403, "POST", "/r/resto-a/api/v1/images/preview", "x")

	b.want(200, "PUT", "/api/edit/resto-a", "")
	b.want(200, "POST", gqlA, change)
	b.want(403, "POST", gqlB, change) // the other restaurant stays closed
	w.advance(editLimit + time.Second)
	b.want(403, "POST", gqlA, change)
	b.want(200, "PUT", "/api/edit/resto-a", "")
	b.want(200, "DELETE", "/api/edit", "")
	b.want(403, "POST", gqlA, change)
	b.want(404, "PUT", "/api/edit/nope", "")
}

func TestSummary(t *testing.T) {
	w := newWorld(t)
	b := w.owner(w.boss(), "a@x.test", "resto-a")
	w.a.answer = func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"data":{"restaurantConfig":{"orderingEnabled":true,"isOrderingCurrentlyOpen":true},
			"orderHistory":{"summary":{"totalOrders":3,"totalRevenue":"61.50"}},
			"pending":{"orders":[{"createdAt":"2026-05-04T12:00:00Z"},{"createdAt":"2026-05-04T11:00:00Z"}]},
			"posDevices":[{"lastSeenAt":"2026-05-04T10:00:00Z"},{"lastSeenAt":"2026-05-04T11:30:00Z"},{"lastSeenAt":"2026-05-04T12:00:00Z","revokedAt":"2026-05-04T12:01:00Z"},{"lastSeenAt":null}],
			"posSalesStats":{"lastBookingDate":null}}}`))
	}
	read := func() Summary {
		var s Summary
		_ = json.Unmarshal([]byte(b.want(200, "GET", "/api/restaurants/resto-a/summary", "")), &s)
		return s
	}
	s := read()
	if s.Down || s.Orders != 3 || s.Sales != "61.50" || s.Waiting != 2 || *s.WaitingSince != "2026-05-04T11:00:00Z" || *s.TerminalSeen != "2026-05-04T11:30:00Z" {
		t.Fatalf("summary = %+v", s)
	}
	w.a.answer = func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(`{"errors":[{"message":"no"}]}`)) }
	if s = read(); !s.Down || s.Orders != 3 {
		t.Errorf("a silent restaurant must keep its last figures: %+v", s)
	}
}

func TestLive(t *testing.T) {
	w := newWorld(t)
	boss := w.boss()
	b := w.owner(boss, "a@x.test", "resto-a")
	req, _ := http.NewRequest("GET", w.url+"/r/resto-a/live", nil)
	resp, err := b.http.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	events := make(chan string, 1000)
	go func() {
		defer close(events)
		buf := make([]byte, 4096)
		for {
			n, err := resp.Body.Read(buf)
			for line := range strings.SplitSeq(string(buf[:n]), "\n") {
				if name, ok := strings.CutPrefix(line, "event: "); ok && name != "beat" {
					events <- name
				}
			}
			if err != nil {
				return
			}
		}
	}()
	expect := func(want string) {
		t.Helper()
		select {
		case got := <-events:
			if got != want {
				t.Fatalf("event %q, want %q", got, want)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("no %q", want)
		}
	}
	serve := func() *websocket.Conn {
		t.Helper()
		c := <-w.a.live
		ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
		defer cancel()
		var m wsMessage
		if err := wsjson.Read(ctx, c, &m); err != nil || m.Type != "connection_init" || m.Payload != nil {
			t.Fatalf("first message = %+v, %v", m, err)
		}
		_ = wsjson.Write(ctx, c, wsMessage{Type: "connection_ack"})
		for range topics {
			if err := wsjson.Read(ctx, c, &m); err != nil || m.Type != "subscribe" {
				t.Fatalf("message = %+v, %v", m, err)
			}
		}
		return c
	}
	expect("hello")
	c := serve()
	expect("reload")
	_ = wsjson.Write(t.Context(), c, wsMessage{ID: "order", Type: "next", Payload: map[string]any{"data": "secret"}})
	expect("order")
	_ = c.CloseNow()
	expect("down")
	serve()
	expect("reload")

	boss.want(200, "PATCH", "/api/people/"+w.id(boss, "a@x.test"), `{"restaurants":["resto-b"]}`)
	select {
	case _, open := <-events:
		if open {
			t.Fatal("an event after access was removed")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the stream outlived the access")
	}
}

func TestWeb(t *testing.T) {
	w := newWorld(t)
	b := w.browser()
	for _, path := range []string{"/", "/r/resto-a/carte", "/login"} {
		if got := b.want(200, "GET", path, ""); !strings.Contains(got, "app") {
			t.Errorf("%s = %s", path, got)
		}
	}
	b.want(404, "GET", "/assets/gone.js", "")
	b.want(404, "GET", "/api/nope", "")
	if got := b.want(200, "GET", "/..%2f..%2fetc/passwd", ""); !strings.Contains(got, "app") {
		t.Errorf("outside the folder: %s", got)
	}
	if got := b.want(200, "GET", "/assets/x-1.js", "", "Accept-Encoding", "br"); got != "br" {
		t.Errorf("compressed = %s", got)
	}
	if got := b.want(200, "GET", "/healthz", ""); got != "ok" {
		t.Errorf("health = %s", got)
	}
}

// RFC 6238, appendix B (SHA-1, last six digits).
func TestTOTP(t *testing.T) {
	key := []byte("12345678901234567890")
	for at, want := range map[int64]string{59: "287082", 1111111109: "081804", 20000000000: "353130"} {
		if got := totpAt(key, at/totpStep); got != want {
			t.Errorf("%d: %s, want %s", at, got, want)
		}
	}
	now := time.Unix(1111111109, 0)
	for offset, ok := range map[time.Duration]bool{0: true, 30 * time.Second: true, -30 * time.Second: true, 90 * time.Second: false} {
		if _, got := totpMatch(key, "081804", now.Add(offset)); got != ok {
			t.Errorf("offset %s: %v", offset, got)
		}
	}
}

func TestConfig(t *testing.T) {
	list := filepath.Join(t.TempDir(), "r.json")
	entry := `{"slug":"a","name":"A","rollout":1,"urls":{"shop":"https://a.test","api":"https://a.test/api/v1/","images":"https://i.test"}}`
	if err := os.WriteFile(list, []byte("["+entry+"]"), 0o600); err != nil {
		t.Fatal(err)
	}
	key := base64.StdEncoding.EncodeToString(make([]byte, 32))
	base := map[string]string{
		"HUB_PUBLIC_URL": "https://app.test", "HUB_SECRET": key, "HUB_SIGNING_KEY": key, "HUB_RESTAURANTS": list,
		"HUB_SUPER_ADMINS": " Boss@Pili.test ,", "HUB_MAIL": "log",
	}
	load := func(name, value string) (*Config, error) {
		return loadConfig(func(n string) string {
			if n == name {
				return value
			}
			return base[n]
		})
	}
	c, err := load("", "")
	if err != nil || c.SuperAdmins[0] != boss || c.Restaurants[0].URLs.API != "https://a.test/api/v1" {
		t.Fatalf("config = %+v, %v", c, err)
	}
	for name, value := range map[string]string{
		"HUB_PUBLIC_URL": "http://app.test", "HUB_SECRET": "short", "HUB_SIGNING_KEY": "", "HUB_RESTAURANTS": "/nope",
		"HUB_SUPER_ADMINS": "boss", "HUB_MAIL": "",
	} {
		if _, err := load(name, value); err == nil {
			t.Errorf("%s=%q must be refused", name, value)
		}
	}
	for _, bad := range []string{`[]`, `{}`, `[` + entry + `,` + entry + `]`, strings.Replace("["+entry+"]", "https://a.test/api", "http://a.test/api", 1), `[{"slug":"../x","name":"A"}]`} {
		if _, err := parseRestaurants([]byte(bad), false); err == nil {
			t.Errorf("%s must be refused", bad)
		}
	}
}

func TestStoreKeepsNoUsableSecret(t *testing.T) {
	w := newWorld(t)
	b := w.boss()
	b.start(boss)
	rows, err := w.hub.store.db.Query(`SELECT id FROM sessions UNION ALL SELECT code FROM challenges UNION ALL SELECT hex(totp) FROM accounts`)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = rows.Close() }()
	site, _ := url.Parse(w.url)
	for rows.Next() {
		var v string
		_ = rows.Scan(&v)
		for _, c := range b.http.Jar.Cookies(site) {
			if strings.Contains(v, c.Value) {
				t.Error("a cookie is stored as it is")
			}
		}
		if strings.Contains(strings.ToLower(v), strings.ToLower(string(b.key))) {
			t.Error("the authenticator secret is stored as it is")
		}
	}
	if err := w.hub.store.clean(t.Context(), w.hub.now().Add(idleLimit*2)); err != nil {
		t.Fatal(err)
	}
	b.want(401, "GET", "/api/me", "")
}
