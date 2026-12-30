// Command hub is the server of app.getpili.be: one address and one set of accounts for the dashboards
// of every restaurant. README.md says how it works.
package main

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		slog.Error("stopped", "error", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	b64 := base64.StdEncoding
	if len(args) == 1 && args[0] == "keys" {
		secret, seed := make([]byte, 32), make([]byte, 32)
		_, _ = rand.Read(secret)
		_, _ = rand.Read(seed)
		fmt.Printf("HUB_SECRET=%s\nHUB_SIGNING_KEY=%s\n", b64.EncodeToString(secret), b64.EncodeToString(seed))
		return nil
	}
	cfg, err := loadConfig(os.Getenv)
	if err != nil {
		return err
	}
	if len(args) == 1 && args[0] == "public-key" {
		fmt.Println(b64.EncodeToString(cfg.SigningKey.Public().(ed25519.PublicKey))) //nolint:forcetypeassert // always this type
		return nil
	}
	store, err := openStore(cfg.DB, cfg.SuperAdmins)
	if err != nil {
		return err
	}
	defer func() { _ = store.db.Close() }()
	if len(args) == 2 && args[0] == "reset-totp" {
		return resetTOTP(store, args[1])
	}
	if len(args) > 0 {
		return errors.New("usage: hub [keys | public-key | reset-totp <e-mail>]")
	}
	return serve(cfg, store)
}

// resetTOTP is the way back in for a super admin who lost their phone.
func resetTOTP(store *Store, address string) error {
	ctx := context.Background()
	email, err := normalEmail(address)
	if err != nil {
		return err
	}
	a, err := store.accountByEmail(ctx, email)
	if err != nil {
		return err
	}
	if _, err := store.exec(ctx, `UPDATE accounts SET totp = NULL, totp_new = NULL WHERE id = ?`, a.ID); err != nil {
		return err
	}
	if _, err := store.exec(ctx, `DELETE FROM sessions WHERE account = ?`, a.ID); err != nil {
		return err
	}
	return store.log(ctx, JournalEntry{At: time.Now().Unix(), Who: "server", Action: "totp_reset", Target: email})
}

func serve(cfg *Config, store *Store) error {
	h := newHub(cfg, store, newMailer(cfg.Mail))
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	go h.housekeeping(ctx, func(err error) { slog.Error("housekeeping", "error", err) })
	server := &http.Server{
		Addr: cfg.Addr, Handler: h.handler(),
		ReadHeaderTimeout: 10 * time.Second, ReadTimeout: time.Minute, IdleTimeout: 2 * time.Minute, MaxHeaderBytes: 32 << 10,
	}
	server.RegisterOnShutdown(h.endStreams) // they never end by themselves; the browsers come back
	failed := make(chan error, 1)
	go func() { failed <- server.ListenAndServe() }()
	slog.Info("listening", "address", cfg.Addr, "restaurants", len(cfg.Restaurants))
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	last, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	err := server.Shutdown(last)
	h.mails.Wait()
	return err
}
