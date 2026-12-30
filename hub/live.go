package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

/*
 * Live updates. The browser listens to one stream of short notices (what changed, never the data) and
 * asks again for what it shows. This server holds the connection to the restaurant's API: after any
 * cut it sends "reload", because the API does not repeat what happened meanwhile. No order can stay
 * unseen.
 */

const (
	liveTokenLife = 12 * time.Hour
	liveSilence   = 40 * time.Second // no answer to a ping for this long: the connection is dead
	liveMaxRetry  = 30 * time.Second
)

// topics maps each subscription to the notice it becomes.
var topics = map[string]string{
	"order":   `subscription { orderCreated { id } }`,
	"status":  `subscription { orderUpdated { id } }`,
	"config":  `subscription { restaurantConfigUpdated { updatedAt } }`,
	"product": `subscription { productUpdated { id } }`,
}

func (h *Hub) live(w http.ResponseWriter, r *http.Request, se *Session) {
	rest, _, ok := h.enter(w, r, se)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), liveTokenLife-time.Minute)
	defer cancel()
	defer context.AfterFunc(h.stopping, cancel)()
	flow := http.NewResponseController(w)
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	send := func(event string) bool {
		_ = flow.SetWriteDeadline(time.Now().Add(10 * time.Second))
		_, err := fmt.Fprintf(w, "event: %s\ndata: {}\n\n", event)
		return err == nil && flow.Flush() == nil
	}
	if !send("hello") {
		return
	}
	notices := make(chan string, 64)
	go h.follow(ctx, se, rest, notices)
	check := time.NewTicker(h.liveCheck)
	defer check.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case event := <-notices:
			if !send(event) {
				return
			}
		case <-check.C:
			// Signed out, or access taken away: the stream ends now, not when the browser leaves.
			now, err := h.checkSession(ctx, se.ID)
			if err != nil || now.Stage != stageFull {
				return
			}
			if _, _, ok := h.access(now, rest.Slug); !ok {
				return
			}
			if !send("beat") {
				return
			}
		}
	}
}

// follow keeps the connection to the restaurant and turns what it says into notices, until ctx ends.
func (h *Hub) follow(ctx context.Context, se *Session, rest Restaurant, notices chan<- string) {
	say := func(event string) {
		select {
		case notices <- event:
		case <-ctx.Done():
		}
	}
	wait := h.liveRetry
	for ctx.Err() == nil {
		up := false
		_ = h.listen(ctx, se, rest, func() {
			up = true
			say("reload") // listening again: whatever happened before is in the next answer
		}, say)
		if up {
			wait = h.liveRetry
		}
		say("down")
		select {
		case <-ctx.Done():
		case <-time.After(wait):
		}
		wait = min(wait*2, liveMaxRetry)
	}
}

type wsMessage struct {
	ID      string `json:"id,omitempty"`
	Type    string `json:"type"`
	Payload any    `json:"payload,omitempty"`
}

// listen subscribes to every topic over one WebSocket (graphql-transport-ws) and returns when it ends.
func (h *Hub) listen(ctx context.Context, se *Session, rest Restaurant, ready func(), say func(string)) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	token, err := h.token(se, rest.Slug, liveTokenLife)
	if err != nil {
		return err
	}
	conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(rest.URLs.API, "http")+"/graphql", &websocket.DialOptions{
		HTTPClient:   &http.Client{Timeout: 15 * time.Second, CheckRedirect: h.http.CheckRedirect},
		HTTPHeader:   http.Header{"Authorization": {"Bearer " + token}, "User-Agent": {"pili-app"}},
		Subprotocols: []string{"graphql-transport-ws"},
	})
	if err != nil {
		return err
	}
	defer func() { _ = conn.CloseNow() }()
	if err := wsjson.Write(ctx, conn, wsMessage{Type: "connection_init"}); err != nil {
		return err
	}
	for {
		m, err := receive(ctx, conn)
		if err != nil {
			return err
		}
		switch m.Type {
		case "connection_ack":
			for id, query := range topics {
				if err := wsjson.Write(ctx, conn, wsMessage{ID: id, Type: "subscribe", Payload: map[string]string{"query": query}}); err != nil {
					return err
				}
			}
			ready()
			go keepAlive(ctx, conn)
		case "ping":
			if err := wsjson.Write(ctx, conn, wsMessage{Type: "pong"}); err != nil {
				return err
			}
		case "next":
			say(m.ID)
		case "error", "complete":
			return errors.New("a subscription ended: " + m.ID)
		}
	}
}

func receive(ctx context.Context, conn *websocket.Conn) (wsMessage, error) {
	ctx, cancel := context.WithTimeout(ctx, liveSilence)
	defer cancel()
	var m wsMessage
	_, raw, err := conn.Read(ctx)
	if err != nil {
		return m, err
	}
	return m, json.Unmarshal(raw, &m)
}

// keepAlive asks for a sign of life; receive gives up when none comes.
func keepAlive(ctx context.Context, conn *websocket.Conn) {
	tick := time.NewTicker(liveSilence / 3)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			if wsjson.Write(ctx, conn, wsMessage{Type: "ping"}) != nil {
				return
			}
		}
	}
}
