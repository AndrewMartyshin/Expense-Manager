package main

import (
	"bytes"
	"io"
	"net/http"
	"strings"
	"time"
)

const pagesURL = "https://zaborshikov.github.io/Expense-Manager-Docs/"

var docsClient = &http.Client{
	Timeout:       10 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

// Only public documentation files are fetched. Never forward session cookies,
// authorization headers or the incoming query string to GitHub Pages.
func serveDocs(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimPrefix(strings.TrimPrefix(r.URL.Path, "/docs"), "/")
	var kind string
	switch path {
	case "", "index.html", "API.html", "ARCHITECTURE.html", "INSTALLATION.html", "case_description.html":
		kind = "text/html; charset=utf-8"
	case "assets/css/style.css":
		kind = "text/css; charset=utf-8"
	case "images/expense-manager-er.png":
		kind = "image/png"
	case "images/tech-stack.svg":
		kind = "image/svg+xml"
	default:
		http.NotFound(w, r)
		return
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, pagesURL+path, nil)
	if err != nil {
		http.Error(w, "Invalid documentation request", 500)
		return
	}
	res, err := docsClient.Do(req)
	if err != nil {
		http.Error(w, "Документация временно недоступна", 502)
		return
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		http.Error(w, "Документация временно недоступна", 502)
		return
	}
	const limit = 5 << 20
	data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || len(data) > limit {
		http.Error(w, "Ошибка загрузки документации", 502)
		return
	}
	if strings.HasPrefix(kind, "text/") {
		data = bytes.ReplaceAll(data, []byte(pagesURL), []byte("/docs/"))
		data = bytes.ReplaceAll(data, []byte("/Expense-Manager-Docs/"), []byte("/docs/"))
		data = bytes.ReplaceAll(data, []byte(`src="images/`), []byte(`src="/docs/images/`))
	}
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' https://img.shields.io data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "public, max-age=300")
	w.Header().Set("Content-Type", kind)
	w.Write(data)
}
