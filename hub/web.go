package main

import (
	"net/http"
	"os"
	"path"
	"strings"
)

// web serves the interface: its files by name, and index.html for every other address, since the
// interface reads the address itself. Files under assets/ carry a hash in their name and never change.
func (h *Hub) web() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			fail(w, http.StatusMethodNotAllowed, "bad_request")
			return
		}
		root, err := os.OpenRoot(h.cfg.Web)
		if err != nil {
			h.broken(w, r, err)
			return
		}
		defer func() { _ = root.Close() }()
		name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if info, err := root.Stat(name); name == "" || err != nil || info.IsDir() {
			if strings.HasPrefix(name, "assets/") {
				http.NotFound(w, r)
				return
			}
			name = "index.html"
		}
		if strings.HasPrefix(name, "assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		w.Header().Set("Content-Type", contentType(name))
		w.Header().Add("Vary", "Accept-Encoding")
		file := name
		if strings.Contains(r.Header.Get("Accept-Encoding"), "br") {
			if _, err := root.Stat(name + ".br"); err == nil {
				file = name + ".br"
				w.Header().Set("Content-Encoding", "br")
			}
		}
		f, err := root.Open(file)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer func() { _ = f.Close() }()
		info, err := f.Stat()
		if err != nil {
			h.broken(w, r, err)
			return
		}
		http.ServeContent(w, r, "", info.ModTime(), f)
	})
}

func contentType(name string) string {
	switch path.Ext(name) {
	case ".html":
		return "text/html; charset=utf-8"
	case ".js":
		return "text/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".png":
		return "image/png"
	case ".woff2":
		return "font/woff2"
	case ".webmanifest", ".json":
		return "application/json"
	}
	return "application/octet-stream"
}
