package main

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strconv"
	"time"

	_ "modernc.org/sqlite" // the database driver
)

// schema holds the migrations, in order; PRAGMA user_version counts those already run. Never edit one
// that was released: add the next.
var schema = []string{`
CREATE TABLE accounts (
	id TEXT PRIMARY KEY,
	email TEXT NOT NULL UNIQUE,
	name TEXT NOT NULL DEFAULT '',
	lang TEXT NOT NULL DEFAULT 'fr',
	totp BLOB,
	totp_new BLOB,
	totp_step INTEGER NOT NULL DEFAULT 0,
	invited_at INTEGER NOT NULL,
	last_seen_at INTEGER
) STRICT;
CREATE TABLE access (
	account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
	restaurant TEXT NOT NULL,
	PRIMARY KEY (account, restaurant)
) STRICT, WITHOUT ROWID;
CREATE TABLE challenges (
	id TEXT PRIMARY KEY,
	account TEXT REFERENCES accounts(id) ON DELETE CASCADE,
	code TEXT NOT NULL,
	attempts INTEGER NOT NULL DEFAULT 0,
	expires_at INTEGER NOT NULL
) STRICT;
CREATE TABLE sessions (
	id TEXT PRIMARY KEY,
	account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
	stage TEXT NOT NULL,
	attempts INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	seen_at INTEGER NOT NULL,
	edit TEXT NOT NULL DEFAULT '',
	edit_until INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX sessions_account ON sessions(account);
CREATE TABLE journal (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	at INTEGER NOT NULL,
	who TEXT NOT NULL,
	action TEXT NOT NULL,
	restaurant TEXT NOT NULL DEFAULT '',
	target TEXT NOT NULL DEFAULT '',
	ip TEXT NOT NULL DEFAULT ''
) STRICT;
`}

// Account is a person who can sign in.
type Account struct {
	ID          string   `json:"id"`
	Email       string   `json:"email"`
	Name        string   `json:"name"`
	Lang        string   `json:"lang"`
	Super       bool     `json:"super"`
	TOTP        bool     `json:"totp"`
	Restaurants []string `json:"restaurants"`
	LastSeenAt  *int64   `json:"lastSeenAt"`
}

// Session stages: what the person still has to do before the session opens anything.
const (
	stageFull   = "full"
	stageTOTP   = "totp"   // type the code of the authenticator app
	stageEnroll = "enroll" // set up an authenticator app first (super admins)
)

// Session is a signed-in browser.
type Session struct {
	ID        string // hash of the cookie
	Stage     string
	CreatedAt int64
	SeenAt    int64
	Edit      string // restaurant a super admin may change now
	EditUntil int64
	Account   *Account
}

// JournalEntry is one line of the journal.
type JournalEntry struct {
	ID         int64  `json:"id"`
	At         int64  `json:"at"`
	Who        string `json:"who"`
	Action     string `json:"action"`
	Restaurant string `json:"restaurant"`
	Target     string `json:"target"`
	IP         string `json:"-"`
}

var errNotFound = errors.New("not found")

// Store is the server's own database: accounts, access, sessions, journal.
type Store struct {
	db     *sql.DB
	supers []string
}

func openStore(path string, supers []string) (*Store, error) {
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)&_txlock=immediate")
	if err != nil {
		return nil, err
	}
	// One connection: a handful of people use this server, and no query can then meet a locked database.
	db.SetMaxOpenConns(1)
	s := &Store{db: db, supers: supers}
	if err := s.migrate(); err != nil {
		_ = db.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) migrate() error {
	var version int
	if err := s.db.QueryRow(`PRAGMA user_version`).Scan(&version); err != nil {
		return err
	}
	if version > len(schema) {
		return errors.New("the database was made by a newer version of this server")
	}
	for i, step := range schema[version:] {
		// user_version is part of the same transaction as the step.
		if _, err := s.db.Exec("BEGIN IMMEDIATE;" + step + "PRAGMA user_version=" + strconv.Itoa(version+i+1) + ";COMMIT;"); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) isSuper(email string) bool { return slices.Contains(s.supers, email) }

const accountColumns = `a.id, a.email, a.name, a.lang, a.totp IS NOT NULL, a.last_seen_at,
	coalesce((SELECT group_concat(restaurant, ',') FROM access WHERE account = a.id), '')`

func (s *Store) scanAccount(scan func(...any) error, extra ...any) (*Account, error) {
	var a Account
	var slugs string
	err := scan(append([]any{&a.ID, &a.Email, &a.Name, &a.Lang, &a.TOTP, &a.LastSeenAt, &slugs}, extra...)...)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound
	}
	if err != nil {
		return nil, err
	}
	a.Super = s.isSuper(a.Email)
	a.Restaurants = splitList(slugs)
	return &a, nil
}

func (s *Store) accountByEmail(ctx context.Context, email string) (*Account, error) {
	return s.scanAccount(s.db.QueryRowContext(ctx, `SELECT `+accountColumns+` FROM accounts a WHERE a.email = ?`, email).Scan)
}

func (s *Store) accountByID(ctx context.Context, id string) (*Account, error) {
	return s.scanAccount(s.db.QueryRowContext(ctx, `SELECT `+accountColumns+` FROM accounts a WHERE a.id = ?`, id).Scan)
}

func (s *Store) accounts(ctx context.Context) ([]*Account, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+accountColumns+` FROM accounts a ORDER BY a.email`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	list := []*Account{}
	for rows.Next() {
		a, err := s.scanAccount(rows.Scan)
		if err != nil {
			return nil, err
		}
		list = append(list, a)
	}
	return list, rows.Err()
}

// createAccount adds a person; a known address returns the existing account.
func (s *Store) createAccount(ctx context.Context, email, name, lang string, now time.Time) (*Account, bool, error) {
	res, err := s.db.ExecContext(ctx, `INSERT INTO accounts (id, email, name, lang, invited_at) VALUES (?, ?, ?, ?, ?)
		ON CONFLICT (email) DO NOTHING`, randomID()[:22], email, name, lang, now.Unix())
	if err != nil {
		return nil, false, err
	}
	n, _ := res.RowsAffected()
	a, err := s.accountByEmail(ctx, email)
	return a, n == 1, err
}

func (s *Store) setAccess(ctx context.Context, account string, slugs []string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.ExecContext(ctx, `DELETE FROM access WHERE account = ?`, account); err != nil {
		return err
	}
	for _, slug := range slugs {
		if _, err := tx.ExecContext(ctx, `INSERT INTO access (account, restaurant) VALUES (?, ?) ON CONFLICT DO NOTHING`, account, slug); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) exec(ctx context.Context, query string, args ...any) (int64, error) {
	res, err := s.db.ExecContext(ctx, query, args...)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

func (s *Store) addChallenge(ctx context.Context, id string, account *Account, code string, expires time.Time) error {
	var owner any
	if account != nil {
		owner = account.ID
	}
	_, err := s.exec(ctx, `INSERT INTO challenges (id, account, code, expires_at) VALUES (?, ?, ?, ?)`, hashID(id), owner, code, expires.Unix())
	return err
}

const maxCodeAttempts = 5

// tryChallenge counts one attempt, then returns the hash to compare with and the account (empty for an unknown address).
func (s *Store) tryChallenge(ctx context.Context, id string, now time.Time) (code, account string, err error) {
	err = s.db.QueryRowContext(ctx, `UPDATE challenges SET attempts = attempts + 1
		WHERE id = ? AND attempts < ? AND expires_at > ? RETURNING code, coalesce(account, '')`,
		hashID(id), maxCodeAttempts, now.Unix()).Scan(&code, &account)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", errNotFound
	}
	return code, account, err
}

func (s *Store) addSession(ctx context.Context, account, stage string, created, now time.Time) (string, error) {
	id := randomID()
	_, err := s.exec(ctx, `INSERT INTO sessions (id, account, stage, created_at, seen_at) VALUES (?, ?, ?, ?, ?)`,
		hashID(id), account, stage, created.Unix(), now.Unix())
	return id, err
}

func (s *Store) sessionByHash(ctx context.Context, hash string) (*Session, error) {
	se := &Session{ID: hash}
	row := s.db.QueryRowContext(ctx, `SELECT `+accountColumns+`, s.stage, s.created_at, s.seen_at, s.edit, s.edit_until
		FROM sessions s JOIN accounts a ON a.id = s.account WHERE s.id = ?`, hash)
	a, err := s.scanAccount(row.Scan, &se.Stage, &se.CreatedAt, &se.SeenAt, &se.Edit, &se.EditUntil)
	se.Account = a
	return se, err
}

func (s *Store) touch(ctx context.Context, se *Session, now time.Time) error {
	if _, err := s.exec(ctx, `UPDATE sessions SET seen_at = ? WHERE id = ?`, now.Unix(), se.ID); err != nil {
		return err
	}
	_, err := s.exec(ctx, `UPDATE accounts SET last_seen_at = ? WHERE id = ?`, now.Unix(), se.Account.ID)
	return err
}

func (s *Store) endSession(ctx context.Context, hash string) error {
	_, err := s.exec(ctx, `DELETE FROM sessions WHERE id = ?`, hash)
	return err
}

// tryTOTP counts one attempt of a session; false once it used them all.
func (s *Store) tryTOTP(ctx context.Context, session string) (bool, error) {
	n, err := s.exec(ctx, `UPDATE sessions SET attempts = attempts + 1 WHERE id = ? AND attempts < ?`, session, maxCodeAttempts)
	return n == 1, err
}

// useTOTPStep accepts a time step once: the same code cannot be used again.
func (s *Store) useTOTPStep(ctx context.Context, account string, step int64) (bool, error) {
	n, err := s.exec(ctx, `UPDATE accounts SET totp_step = ? WHERE id = ? AND totp_step < ?`, step, account, step)
	return n == 1, err
}

func (s *Store) totpSecret(ctx context.Context, account, column string) ([]byte, error) {
	var sealed []byte
	query := `SELECT totp FROM accounts WHERE id = ?`
	if column == "totp_new" {
		query = `SELECT totp_new FROM accounts WHERE id = ?`
	}
	if err := s.db.QueryRowContext(ctx, query, account).Scan(&sealed); err != nil {
		return nil, err
	}
	if sealed == nil {
		return nil, errNotFound
	}
	return sealed, nil
}

func (s *Store) log(ctx context.Context, e JournalEntry) error {
	_, err := s.exec(ctx, `INSERT INTO journal (at, who, action, restaurant, target, ip) VALUES (?, ?, ?, ?, ?, ?)`,
		e.At, e.Who, e.Action, e.Restaurant, e.Target, e.IP)
	return err
}

func (s *Store) journal(ctx context.Context, before int64, limit int) ([]JournalEntry, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, at, who, action, restaurant, target FROM journal
		WHERE ? = 0 OR id < ? ORDER BY id DESC LIMIT ?`, before, before, limit)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	list := []JournalEntry{}
	for rows.Next() {
		var e JournalEntry
		if err := rows.Scan(&e.ID, &e.At, &e.Who, &e.Action, &e.Restaurant, &e.Target); err != nil {
			return nil, err
		}
		list = append(list, e)
	}
	return list, rows.Err()
}

// clean removes what has expired. The journal keeps the address of a connection for 90 days.
func (s *Store) clean(ctx context.Context, now time.Time) error {
	for query, limit := range map[string]time.Time{
		`DELETE FROM challenges WHERE expires_at < ?`:                now,
		`DELETE FROM sessions WHERE seen_at < ?`:                     now.Add(-idleLimit),
		`UPDATE journal SET ip = '' WHERE ip <> '' AND at < ?`:       now.AddDate(0, 0, -90),
		`DELETE FROM sessions WHERE stage <> 'full' AND seen_at < ?`: now.Add(-stageLimit),
	} {
		if _, err := s.exec(ctx, query, limit.Unix()); err != nil {
			return err
		}
	}
	return nil
}
