package main

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
)

/* What only Pili can do: people and their access, the journal, and changing a restaurant for a while. */

func (h *Hub) people(w http.ResponseWriter, r *http.Request, _ *Session) {
	list, err := h.store.accounts(r.Context())
	if err != nil {
		h.broken(w, r, err)
		return
	}
	reply(w, http.StatusOK, list)
}

// slugs checks a list of restaurants typed by a super admin.
func (h *Hub) slugs(list []string) ([]string, bool) {
	list = slices.Clone(list)
	slices.Sort(list)
	list = slices.Compact(list)
	for _, slug := range list {
		if _, ok := h.restaurant(slug); !ok {
			return nil, false
		}
	}
	return list, true
}

func (h *Hub) names(slugs []string) string {
	var names []string
	for _, slug := range slugs {
		if r, ok := h.restaurant(slug); ok {
			names = append(names, r.Name)
		}
	}
	return strings.Join(names, ", ")
}

func (h *Hub) invite(w http.ResponseWriter, r *http.Request, se *Session) {
	in, ok := read[struct {
		Email, Name, Lang string
		Restaurants       []string
	}](w, r)
	if !ok {
		return
	}
	email, err := normalEmail(in.Email)
	if err != nil {
		fail(w, http.StatusBadRequest, "email_invalid")
		return
	}
	slugs, ok := h.slugs(in.Restaurants)
	if !ok || len(slugs) == 0 || !slices.Contains(langs, in.Lang) || len(in.Name) > 100 {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	a, created, err := h.store.createAccount(r.Context(), email, strings.TrimSpace(in.Name), in.Lang, h.now())
	if err != nil {
		h.broken(w, r, err)
		return
	}
	if !created {
		fail(w, http.StatusConflict, "email_known")
		return
	}
	if err := h.store.setAccess(r.Context(), a.ID, slugs); err != nil {
		h.broken(w, r, err)
		return
	}
	if err := h.journal(r, se.Account.Email, "invited", strings.Join(slugs, ","), email); err != nil {
		h.broken(w, r, err)
		return
	}
	subject, text := mailText(inviteMail, in.Lang, h.names(slugs), h.cfg.PublicURL.String())
	h.send(email, subject, text)
	a.Restaurants = slugs
	reply(w, http.StatusCreated, a)
}

// person returns the account of the path; it answers the request itself when there is none.
func (h *Hub) person(w http.ResponseWriter, r *http.Request) (*Account, bool) {
	a, err := h.store.accountByID(r.Context(), r.PathValue("id"))
	if errors.Is(err, errNotFound) {
		fail(w, http.StatusNotFound, "not_found")
		return nil, false
	}
	if err != nil {
		h.broken(w, r, err)
		return nil, false
	}
	return a, true
}

func (h *Hub) changePerson(w http.ResponseWriter, r *http.Request, se *Session) {
	a, ok := h.person(w, r)
	if !ok {
		return
	}
	in, ok := read[struct{ Restaurants []string }](w, r)
	if !ok {
		return
	}
	slugs, ok := h.slugs(in.Restaurants)
	if !ok {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	if err := h.store.setAccess(r.Context(), a.ID, slugs); err != nil {
		h.broken(w, r, err)
		return
	}
	if err := h.journal(r, se.Account.Email, "access_changed", strings.Join(slugs, ","), a.Email); err != nil {
		h.broken(w, r, err)
		return
	}
	a.Restaurants = slugs
	reply(w, http.StatusOK, a)
}

func (h *Hub) removePerson(w http.ResponseWriter, r *http.Request, se *Session) {
	a, ok := h.person(w, r)
	if !ok {
		return
	}
	if a.Super {
		// Their address comes from the settings of the server; removing the row would change nothing.
		fail(w, http.StatusForbidden, "super_admin")
		return
	}
	if _, err := h.store.exec(r.Context(), `DELETE FROM accounts WHERE id = ?`, a.ID); err != nil {
		h.broken(w, r, err)
		return
	}
	if err := h.journal(r, se.Account.Email, "removed", strings.Join(a.Restaurants, ","), a.Email); err != nil {
		h.broken(w, r, err)
		return
	}
	reply(w, http.StatusOK, struct{}{})
}

// resetTOTP is for someone who lost their phone. A super admin cannot reset one of another super admin
// from here: that is done on the server (hub reset-totp).
func (h *Hub) resetTOTP(w http.ResponseWriter, r *http.Request, se *Session) {
	a, ok := h.person(w, r)
	if !ok {
		return
	}
	if a.Super {
		fail(w, http.StatusForbidden, "super_admin")
		return
	}
	if _, err := h.store.exec(r.Context(), `UPDATE accounts SET totp = NULL, totp_new = NULL WHERE id = ?`, a.ID); err != nil {
		h.broken(w, r, err)
		return
	}
	if err := h.journal(r, se.Account.Email, "totp_reset", "", a.Email); err != nil {
		h.broken(w, r, err)
		return
	}
	reply(w, http.StatusOK, struct{}{})
}

func (h *Hub) readJournal(w http.ResponseWriter, r *http.Request, _ *Session) {
	before, _ := strconv.ParseInt(r.URL.Query().Get("before"), 10, 64)
	list, err := h.store.journal(r.Context(), before, 100)
	if err != nil {
		h.broken(w, r, err)
		return
	}
	reply(w, http.StatusOK, list)
}

func (h *Hub) startEdit(w http.ResponseWriter, r *http.Request, se *Session) {
	slug := r.PathValue("slug")
	if _, ok := h.restaurant(slug); !ok {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	// The journal first: no change without a trace of who opened the restaurant.
	if err := h.journal(r, se.Account.Email, "edit_started", slug, ""); err != nil {
		h.broken(w, r, err)
		return
	}
	se.Edit, se.EditUntil = slug, h.now().Add(editLimit).Unix()
	h.saveEdit(w, r, se)
}

func (h *Hub) stopEdit(w http.ResponseWriter, r *http.Request, se *Session) {
	se.Edit, se.EditUntil = "", 0
	h.saveEdit(w, r, se)
}

func (h *Hub) saveEdit(w http.ResponseWriter, r *http.Request, se *Session) {
	if _, err := h.store.exec(r.Context(), `UPDATE sessions SET edit = ?, edit_until = ? WHERE id = ?`, se.Edit, se.EditUntil, se.ID); err != nil {
		h.broken(w, r, err)
		return
	}
	reply(w, http.StatusOK, map[string]any{"edit": se.Edit, "editUntil": se.EditUntil})
}

// housekeeping removes what has expired, now and every hour.
func (h *Hub) housekeeping(ctx context.Context, report func(error)) {
	tick := time.NewTicker(time.Hour)
	defer tick.Stop()
	for {
		if err := h.store.clean(ctx, h.now()); err != nil {
			report(err)
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}
