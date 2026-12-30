package main

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/mail"
	"net/url"
	"os"
	"regexp"
	"strings"
)

// Restaurant is one entry of restaurants.json (repository pili-infra, folder restaurants/). Fields of
// that file which this server does not need are ignored.
type Restaurant struct {
	Slug string `json:"slug"`
	Name string `json:"name"`
	URLs struct {
		Shop   string `json:"shop"`
		API    string `json:"api"`
		Images string `json:"images"`
	} `json:"urls"`
}

// Config is what the server reads from its environment (README.md).
type Config struct {
	Addr         string
	PublicURL    *url.URL
	DB           string
	Web          string
	Restaurants  []Restaurant
	Secret       []byte
	SigningKey   ed25519.PrivateKey
	SuperAdmins  []string
	IPHeader     string
	Mail         MailConfig
	InsecureHTTP bool
}

var slugPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,39}$`)

func loadConfig(env func(string) string) (*Config, error) {
	or := func(name, fallback string) string {
		if v := strings.TrimSpace(env(name)); v != "" {
			return v
		}
		return fallback
	}
	c := &Config{
		Addr:     or("HUB_ADDR", ":8080"),
		DB:       or("HUB_DB", "hub.db"),
		Web:      or("HUB_WEB", "dist"),
		IPHeader: or("HUB_CLIENT_IP_HEADER", ""),
		Mail: MailConfig{
			From:      or("HUB_MAIL_FROM", ""),
			SecretKey: or("SCW_SECRET_KEY", ""),
			ProjectID: or("SCW_DEFAULT_PROJECT_ID", ""),
			Region:    or("SCW_REGION", "fr-par"),
		},
	}
	var err error
	if c.PublicURL, err = url.Parse(or("HUB_PUBLIC_URL", "")); err != nil || c.PublicURL.Host == "" {
		return nil, errors.New("HUB_PUBLIC_URL must be the address people open, e.g. https://app.example.com")
	}
	// Plain HTTP only on this machine: cookies would otherwise travel in the clear.
	host := c.PublicURL.Hostname()
	c.InsecureHTTP = c.PublicURL.Scheme == "http" && (host == "localhost" || host == "127.0.0.1")
	if c.PublicURL.Scheme != "https" && !c.InsecureHTTP {
		return nil, errors.New("HUB_PUBLIC_URL must use https")
	}
	if c.Secret, err = key32(env, "HUB_SECRET"); err != nil {
		return nil, err
	}
	seed, err := key32(env, "HUB_SIGNING_KEY")
	if err != nil {
		return nil, err
	}
	c.SigningKey = ed25519.NewKeyFromSeed(seed)
	for part := range strings.SplitSeq(env("HUB_SUPER_ADMINS"), ",") {
		if strings.TrimSpace(part) == "" {
			continue
		}
		email, err := normalEmail(part)
		if err != nil {
			return nil, errors.New("HUB_SUPER_ADMINS holds something that is not an e-mail address")
		}
		c.SuperAdmins = append(c.SuperAdmins, email)
	}
	raw, err := os.ReadFile(or("HUB_RESTAURANTS", "restaurants.json"))
	if err != nil {
		return nil, fmt.Errorf("list of restaurants: %w", err)
	}
	if c.Restaurants, err = parseRestaurants(raw, c.InsecureHTTP); err != nil {
		return nil, err
	}
	if !c.Mail.enabled() && !c.InsecureHTTP && env("HUB_MAIL") != "log" {
		return nil, errors.New("no e-mail settings: sign-in codes could not be sent (HUB_MAIL=log writes them to the log instead)")
	}
	return c, nil
}

func key32(env func(string) string, name string) ([]byte, error) {
	key, err := base64.StdEncoding.DecodeString(strings.TrimSpace(env(name)))
	if err != nil || len(key) != 32 {
		return nil, fmt.Errorf("%s must be 32 random bytes in base64 (make both with: hub keys)", name)
	}
	return key, nil
}

func parseRestaurants(raw []byte, allowHTTP bool) ([]Restaurant, error) {
	var list []Restaurant
	if err := json.Unmarshal(raw, &list); err != nil {
		return nil, fmt.Errorf("list of restaurants: %w", err)
	}
	seen := map[string]bool{}
	for i, r := range list {
		if !slugPattern.MatchString(r.Slug) || seen[r.Slug] || r.Name == "" {
			return nil, fmt.Errorf("list of restaurants: entry %d has a missing, invalid or repeated slug, or no name", i+1)
		}
		seen[r.Slug] = true
		for _, address := range []string{r.URLs.API, r.URLs.Images, r.URLs.Shop} {
			u, err := url.Parse(address)
			if err != nil || u.Host == "" || (u.Scheme != "https" && (u.Scheme != "http" || !allowHTTP)) {
				return nil, fmt.Errorf("list of restaurants: %s needs https addresses for api, images and shop", r.Slug)
			}
		}
		list[i].URLs.API = strings.TrimRight(r.URLs.API, "/")
		list[i].URLs.Images = strings.TrimRight(r.URLs.Images, "/")
	}
	if len(list) == 0 {
		return nil, errors.New("list of restaurants: empty")
	}
	return list, nil
}

func normalEmail(s string) (string, error) {
	a, err := mail.ParseAddress(strings.TrimSpace(s))
	if err != nil || a.Name != "" || len(a.Address) > 254 {
		return "", errors.New("not an e-mail address")
	}
	return strings.ToLower(a.Address), nil
}
