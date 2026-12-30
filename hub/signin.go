package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"
)

/*
 * Signing in: an e-mail address, then the six-digit code sent to it, then, for whoever has one, the
 * code of an authenticator app. There are no passwords. Super admins must have an authenticator app.
 */

// signIn sends a code. The answer is the same whether the address is known or not.
func (h *Hub) signIn(w http.ResponseWriter, r *http.Request) {
	in, ok := read[struct{ Email, Lang string }](w, r)
	if !ok {
		return
	}
	email, err := normalEmail(in.Email)
	if err != nil {
		fail(w, http.StatusBadRequest, "email_invalid")
		return
	}
	now := h.now()
	if !h.limits.allow("signin-ip "+h.clientIP(r), 30, time.Hour, now) || // Per address and origin first: a stranger must not be able to keep someone from signing in.
		!h.limits.allow("signin "+email+" "+h.clientIP(r), 10, time.Hour, now) || !h.limits.allow("signin "+email, 40, time.Hour, now) {
		fail(w, http.StatusTooManyRequests, "too_many")
		return
	}
	if !slices.Contains(langs, in.Lang) {
		in.Lang = "fr"
	}
	a, err := h.store.accountByEmail(r.Context(), email)
	if errors.Is(err, errNotFound) && h.store.isSuper(email) {
		a, _, err = h.store.createAccount(r.Context(), email, "", in.Lang, now)
	}
	if errors.Is(err, errNotFound) {
		a, err = nil, nil
	}
	if err != nil {
		h.broken(w, r, err)
		return
	}
	challenge, code := randomID(), newCode()
	if err := h.store.addChallenge(r.Context(), challenge, a, codeHash(h.cfg.Secret, challenge, code), now.Add(challengeLimit)); err != nil {
		h.broken(w, r, err)
		return
	}
	if a != nil {
		subject, text := mailText(codeMail, in.Lang, code)
		h.send(a.Email, subject, text)
	}
	h.setCookie(w, challengeCookie, challenge, challengeLimit)
	reply(w, http.StatusOK, struct{}{})
}

// send mails in the background, so that the time of the answer does not tell a known address from an unknown one.
func (h *Hub) send(to, subject, text string) {
	h.mails.Go(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		if err := h.mail.Send(ctx, to, subject, text); err != nil {
			slog.Error("e-mail not sent", "subject", subject, "error", err)
		}
	})
}

func (h *Hub) signInCode(w http.ResponseWriter, r *http.Request) {
	in, ok := read[struct{ Code string }](w, r)
	if !ok {
		return
	}
	c, err := r.Cookie(h.cookieName(challengeCookie))
	if err != nil {
		fail(w, http.StatusUnauthorized, "code_expired")
		return
	}
	want, account, err := h.store.tryChallenge(r.Context(), c.Value, h.now())
	if errors.Is(err, errNotFound) {
		fail(w, http.StatusUnauthorized, "code_expired")
		return
	}
	if err != nil {
		h.broken(w, r, err)
		return
	}
	got := codeHash(h.cfg.Secret, c.Value, digits(in.Code))
	if !hmac.Equal([]byte(got), []byte(want)) || account == "" {
		fail(w, http.StatusUnauthorized, "code_wrong")
		return
	}
	// Used: the row goes, and only the request that removed it goes on.
	if n, err := h.store.exec(r.Context(), `DELETE FROM challenges WHERE id = ?`, hashID(c.Value)); err != nil || n != 1 {
		fail(w, http.StatusUnauthorized, "code_expired")
		return
	}
	a, err := h.store.accountByID(r.Context(), account)
	if err != nil {
		h.broken(w, r, err)
		return
	}
	h.setCookie(w, challengeCookie, "", 0)
	stage := stageFull
	switch {
	case a.TOTP:
		stage = stageTOTP
	case a.Super:
		stage = stageEnroll
	}
	h.open(w, r, a, stage)
}

// open starts a session at the given stage, under a new cookie, and answers with it.
func (h *Hub) open(w http.ResponseWriter, r *http.Request, a *Account, stage string) {
	now := h.now()
	id, err := h.store.addSession(r.Context(), a.ID, stage, now, now)
	if err != nil {
		h.broken(w, r, err)
		return
	}
	if stage == stageFull {
		if err := h.journal(r, a.Email, "signed_in", "", ""); err != nil {
			h.broken(w, r, err)
			return
		}
	}
	h.setCookie(w, sessionCookie, id, idleLimit)
	se, err := h.store.sessionByHash(r.Context(), hashID(id))
	if err != nil {
		h.broken(w, r, err)
		return
	}
	reply(w, http.StatusOK, h.meOf(se))
}

func (h *Hub) signInTOTP(w http.ResponseWriter, r *http.Request) {
	in, ok := read[struct{ Code string }](w, r)
	if !ok {
		return
	}
	se, ok := h.at(w, r, stageTOTP)
	if !ok {
		return
	}
	allowed, err := h.store.tryTOTP(r.Context(), se.ID)
	if err != nil {
		h.broken(w, r, err)
		return
	}
	if !allowed {
		_ = h.store.endSession(r.Context(), se.ID)
		fail(w, http.StatusUnauthorized, "signed_out")
		return
	}
	good, err := h.checkTOTP(r.Context(), se.Account, "totp", in.Code)
	if err != nil {
		h.broken(w, r, err)
		return
	}
	if !good {
		fail(w, http.StatusUnauthorized, "code_wrong")
		return
	}
	if err := h.store.endSession(r.Context(), se.ID); err != nil {
		h.broken(w, r, err)
		return
	}
	h.open(w, r, se.Account, stageFull)
}

// at returns the session when it is at one of the stages; it answers the request itself otherwise.
func (h *Hub) at(w http.ResponseWriter, r *http.Request, stages ...string) (*Session, bool) {
	se, err := h.session(r)
	if errors.Is(err, errNotFound) || (err == nil && !slices.Contains(stages, se.Stage)) {
		fail(w, http.StatusUnauthorized, "signed_out")
		return nil, false
	}
	if err != nil {
		h.broken(w, r, err)
		return nil, false
	}
	return se, true
}

func (h *Hub) checkTOTP(ctx context.Context, a *Account, column, code string) (bool, error) {
	sealed, err := h.store.totpSecret(ctx, a.ID, column)
	if errors.Is(err, errNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	key, err := open(h.cfg.Secret, sealed, a.ID)
	if err != nil {
		return false, err
	}
	step, ok := totpMatch(key, digits(code), h.now())
	if !ok {
		return false, nil
	}
	return h.store.useTOTPStep(ctx, a.ID, step)
}

// totpSetup makes a new secret for the authenticator app; it counts only once confirmed.
func (h *Hub) totpSetup(w http.ResponseWriter, r *http.Request) {
	se, ok := h.at(w, r, stageEnroll, stageFull)
	if !ok {
		return
	}
	if se.Account.TOTP {
		fail(w, http.StatusConflict, "totp_already")
		return
	}
	key := make([]byte, 20)
	_, _ = rand.Read(key)
	if _, err := h.store.exec(r.Context(), `UPDATE accounts SET totp_new = ? WHERE id = ? AND totp IS NULL`,
		seal(h.cfg.Secret, key, se.Account.ID), se.Account.ID); err != nil {
		h.broken(w, r, err)
		return
	}
	reply(w, http.StatusOK, map[string]string{"secret": b32.EncodeToString(key), "uri": totpURI(key, se.Account.Email)})
}

func (h *Hub) totpConfirm(w http.ResponseWriter, r *http.Request) {
	in, ok := read[struct{ Code string }](w, r)
	if !ok {
		return
	}
	se, ok := h.at(w, r, stageEnroll, stageFull)
	if !ok {
		return
	}
	good, err := h.checkTOTP(r.Context(), se.Account, "totp_new", in.Code)
	if err != nil {
		h.broken(w, r, err)
		return
	}
	if !good {
		fail(w, http.StatusUnauthorized, "code_wrong")
		return
	}
	if _, err := h.store.exec(r.Context(), `UPDATE accounts SET totp = totp_new, totp_new = NULL WHERE id = ? AND totp_new IS NOT NULL`, se.Account.ID); err != nil {
		h.broken(w, r, err)
		return
	}
	if err := h.journal(r, se.Account.Email, "totp_on", "", ""); err != nil {
		h.broken(w, r, err)
		return
	}
	// Every other session of the account was opened without it.
	if _, err := h.store.exec(r.Context(), `DELETE FROM sessions WHERE account = ?`, se.Account.ID); err != nil {
		h.broken(w, r, err)
		return
	}
	se.Account.TOTP = true
	h.open(w, r, se.Account, stageFull)
}

func (h *Hub) totpRemove(w http.ResponseWriter, r *http.Request, se *Session) {
	if se.Account.Super {
		fail(w, http.StatusForbidden, "totp_required")
		return
	}
	in, ok := read[struct{ Code string }](w, r)
	if !ok {
		return
	}
	if !h.limits.allow("totp "+se.Account.ID, 10, time.Hour, h.now()) {
		fail(w, http.StatusTooManyRequests, "too_many")
		return
	}
	good, err := h.checkTOTP(r.Context(), se.Account, "totp", in.Code)
	if err != nil {
		h.broken(w, r, err)
		return
	}
	if !good {
		fail(w, http.StatusUnauthorized, "code_wrong")
		return
	}
	if _, err := h.store.exec(r.Context(), `UPDATE accounts SET totp = NULL WHERE id = ?`, se.Account.ID); err != nil {
		h.broken(w, r, err)
		return
	}
	if err := h.journal(r, se.Account.Email, "totp_off", "", ""); err != nil {
		h.broken(w, r, err)
		return
	}
	reply(w, http.StatusOK, struct{}{})
}

func (h *Hub) signOut(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(h.cookieName(sessionCookie)); err == nil {
		if err := h.store.endSession(r.Context(), hashID(c.Value)); err != nil {
			h.broken(w, r, err)
			return
		}
	}
	h.setCookie(w, sessionCookie, "", 0)
	reply(w, http.StatusOK, struct{}{})
}

// Me is what the interface knows about the person signed in.
type Me struct {
	*Account
	Stage       string         `json:"stage"`
	Restaurants []MyRestaurant `json:"restaurants"`
	Edit        string         `json:"edit"`
	EditUntil   int64          `json:"editUntil"`
}

// MyRestaurant is a restaurant the person may open.
type MyRestaurant struct {
	Slug   string `json:"slug"`
	Name   string `json:"name"`
	Shop   string `json:"shop"`
	API    string `json:"api"`
	Images string `json:"images"`
}

func (h *Hub) meOf(se *Session) Me {
	m := Me{Account: se.Account, Stage: se.Stage, Restaurants: []MyRestaurant{}}
	if se.Stage != stageFull {
		return m
	}
	if h.now().Unix() < se.EditUntil {
		m.Edit, m.EditUntil = se.Edit, se.EditUntil
	}
	for _, r := range h.cfg.Restaurants {
		if _, _, ok := h.access(se, r.Slug); ok {
			m.Restaurants = append(m.Restaurants, MyRestaurant{r.Slug, r.Name, r.URLs.Shop, r.URLs.API, r.URLs.Images})
		}
	}
	return m
}

func (h *Hub) me(w http.ResponseWriter, r *http.Request) {
	se, err := h.session(r)
	if errors.Is(err, errNotFound) {
		fail(w, http.StatusUnauthorized, "signed_out")
		return
	}
	if err != nil {
		h.broken(w, r, err)
		return
	}
	reply(w, http.StatusOK, h.meOf(se))
}

func (h *Hub) changeMe(w http.ResponseWriter, r *http.Request, se *Session) {
	in, ok := read[struct{ Lang string }](w, r)
	if !ok {
		return
	}
	if !slices.Contains(langs, in.Lang) {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	if _, err := h.store.exec(r.Context(), `UPDATE accounts SET lang = ? WHERE id = ?`, in.Lang, se.Account.ID); err != nil {
		h.broken(w, r, err)
		return
	}
	reply(w, http.StatusOK, struct{}{})
}

// digits keeps the digits of a typed code: people add spaces.
func digits(s string) string {
	return strings.Map(func(c rune) rune {
		if c < '0' || c > '9' {
			return -1
		}
		return c
	}, s)
}
