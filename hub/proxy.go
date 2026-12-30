package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strings"

	"github.com/vektah/gqlparser/v2/ast"
	"github.com/vektah/gqlparser/v2/parser"
)

/*
 * The way to a restaurant's API. Nothing the browser sends is passed on but the body and a few
 * harmless headers, and nothing comes back but the body and its type: no cookie, no address, no
 * token crosses in either direction.
 */

const (
	maxGraphQL = 1 << 20
	maxUpload  = 25 << 20
)

// errReadOnly: a super admin who only looks tried to change something.
var errReadOnly = errors.New("read only")

// enter checks access for a proxied request; it answers the request itself when there is none.
func (h *Hub) enter(w http.ResponseWriter, r *http.Request, se *Session) (rest Restaurant, write, ok bool) {
	rest, write, ok = h.access(se, r.PathValue("slug"))
	if !ok {
		fail(w, http.StatusForbidden, "no_access")
	}
	return rest, write, ok
}

func (h *Hub) proxyGraphQL(w http.ResponseWriter, r *http.Request, se *Session) {
	rest, write, ok := h.enter(w, r, se)
	if !ok {
		return
	}
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	switch kind {
	case "application/json":
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxGraphQL))
		if err != nil {
			fail(w, http.StatusRequestEntityTooLarge, "too_large")
			return
		}
		if !write {
			if err := onlyReads(body); err != nil {
				fail(w, http.StatusForbidden, "read_only")
				return
			}
		}
		h.pass(w, r, se, rest, "/graphql", bytes.NewReader(body))
	case "multipart/form-data": // a photo with its product
		if !write {
			fail(w, http.StatusForbidden, "read_only")
			return
		}
		h.pass(w, r, se, rest, "/graphql", http.MaxBytesReader(w, r.Body, maxUpload))
	default:
		fail(w, http.StatusUnsupportedMediaType, "bad_request")
	}
}

// onlyReads refuses anything but queries. A body it cannot read is refused too.
func onlyReads(body []byte) error {
	var in struct {
		Query *string `json:"query"`
	}
	if err := json.Unmarshal(body, &in); err != nil || in.Query == nil {
		return errReadOnly
	}
	// Go matches "Query" and "QUERY" too, and the last one wins: count them, so that the API cannot read another.
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(body, &fields); err != nil {
		return errReadOnly
	}
	n := 0
	for name := range fields {
		if strings.EqualFold(name, "query") {
			n++
		}
	}
	doc, err := parser.ParseQueryWithTokenLimit(&ast.Source{Input: *in.Query}, 5000)
	if err != nil || n != 1 || len(doc.Operations) == 0 {
		return errReadOnly
	}
	for _, op := range doc.Operations {
		if op.Operation != ast.Query {
			return errReadOnly
		}
	}
	return nil
}

func (h *Hub) proxyImagePreview(w http.ResponseWriter, r *http.Request, se *Session) {
	rest, write, ok := h.enter(w, r, se)
	if !ok {
		return
	}
	if !write {
		fail(w, http.StatusForbidden, "read_only")
		return
	}
	h.pass(w, r, se, rest, "/images/preview", http.MaxBytesReader(w, r.Body, maxUpload))
}

var idPattern = regexp.MustCompile(`^[0-9a-fA-F-]{36}$`)

func (h *Hub) proxyInvoice(w http.ResponseWriter, r *http.Request, se *Session) {
	rest, _, ok := h.enter(w, r, se)
	if !ok {
		return
	}
	if !idPattern.MatchString(r.PathValue("id")) {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	h.pass(w, r, se, rest, "/orders/"+r.PathValue("id")+"/invoice", nil)
}

func (h *Hub) pass(w http.ResponseWriter, r *http.Request, se *Session, rest Restaurant, path string, body io.Reader) {
	req, err := http.NewRequestWithContext(r.Context(), r.Method, rest.URLs.API+path, body)
	if err != nil {
		h.broken(w, r, err)
		return
	}
	for _, name := range []string{"Content-Type", "Accept", "Accept-Language"} {
		if v := r.Header.Get(name); v != "" {
			req.Header.Set(name, v)
		}
	}
	resp, err := h.call(req, se, rest.Slug)
	if err != nil {
		if r.Context().Err() == nil {
			slog.Warn("a restaurant does not answer", "restaurant", rest.Slug, "error", withoutURL(err))
		}
		fail(w, http.StatusBadGateway, "restaurant_down")
		return
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode >= 500 || resp.StatusCode/100 == 3 {
		// 401 is between this server and the API, not about the person's session.
		slog.Warn("a restaurant refused or failed", "restaurant", rest.Slug, "path", path, "status", resp.StatusCode)
		fail(w, http.StatusBadGateway, "restaurant_down")
		return
	}
	for _, name := range []string{"Content-Type", "Content-Disposition"} {
		if v := resp.Header.Get(name); v != "" {
			w.Header().Set(name, v)
		}
	}
	// Whatever a restaurant sends is data: opened on its own, it can run nothing on this address.
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}

func (h *Hub) call(req *http.Request, se *Session, slug string) (*http.Response, error) {
	token, err := h.token(se, slug, requestTokenTTL)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("User-Agent", "pili-app")
	return h.http.Do(req)
}

// withoutURL keeps the cause of a failed call: the address would only repeat the restaurant.
func withoutURL(err error) error {
	var u *url.Error
	if errors.As(err, &u) {
		return u.Err
	}
	return err
}

// query runs one GraphQL query of this server for the person signed in.
func (h *Hub) query(ctx context.Context, se *Session, rest Restaurant, query string, vars map[string]any, out any) error {
	body, err := json.Marshal(map[string]any{"query": query, "variables": vars})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, rest.URLs.API+"/graphql", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := h.call(req, se, rest.Slug)
	if err != nil {
		return withoutURL(err)
	}
	defer func() { _ = resp.Body.Close() }()
	var answer struct {
		Data   json.RawMessage
		Errors []struct{ Message string }
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(&answer); err != nil {
		return errors.New("the answer is not GraphQL (" + resp.Status + ")")
	}
	if len(answer.Errors) > 0 {
		return errors.New(answer.Errors[0].Message)
	}
	return json.Unmarshal(answer.Data, out)
}

func originOf(address string) string {
	u, err := url.Parse(address)
	if err != nil {
		return ""
	}
	return u.Scheme + "://" + u.Host
}
