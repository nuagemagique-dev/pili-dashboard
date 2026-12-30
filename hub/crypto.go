package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1" //nolint:gosec // RFC 6238 authenticator apps use SHA-1
	"crypto/sha256"
	"encoding/base32"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/url"
	"time"
)

// randomID returns 32 random bytes, for cookies. Only its hash is stored.
func randomID() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b) // never fails (crypto/rand)
	return base64.RawURLEncoding.EncodeToString(b)
}

func hashID(id string) string {
	sum := sha256.Sum256([]byte(id))
	return hex.EncodeToString(sum[:])
}

// newCode returns a six-digit sign-in code.
func newCode() string {
	n, _ := rand.Int(rand.Reader, big.NewInt(1_000_000))
	return fmt.Sprintf("%06d", n)
}

// subKey derives one key per use from HUB_SECRET.
func subKey(secret []byte, use string) []byte {
	m := hmac.New(sha256.New, secret)
	m.Write([]byte(use))
	return m.Sum(nil)
}

// codeHash ties a code to its challenge: six digits alone could be found again from a copy of the database.
func codeHash(secret []byte, challenge, code string) string {
	m := hmac.New(sha256.New, subKey(secret, "sign-in code"))
	m.Write([]byte(challenge + "|" + code))
	return hex.EncodeToString(m.Sum(nil))
}

func sealer(secret []byte) cipher.AEAD {
	block, _ := aes.NewCipher(subKey(secret, "authenticator secret"))
	aead, _ := cipher.NewGCMWithRandomNonce(block)
	return aead
}

func seal(secret, plain []byte, owner string) []byte {
	return sealer(secret).Seal(nil, nil, plain, []byte(owner))
}

func open(secret, sealed []byte, owner string) ([]byte, error) {
	return sealer(secret).Open(nil, nil, sealed, []byte(owner))
}

const totpStep = 30

var b32 = base32.StdEncoding.WithPadding(base32.NoPadding)

func totpAt(key []byte, step int64) string {
	var msg [8]byte
	binary.BigEndian.PutUint64(msg[:], uint64(step)) //nolint:gosec // steps are positive
	m := hmac.New(sha1.New, key)
	m.Write(msg[:])
	sum := m.Sum(nil)
	at := sum[len(sum)-1] & 0x0f
	return fmt.Sprintf("%06d", (binary.BigEndian.Uint32(sum[at:at+4])&0x7fffffff)%1_000_000)
}

// totpMatch returns the time step the code belongs to, one step early or late included.
func totpMatch(key []byte, code string, now time.Time) (int64, bool) {
	current := now.Unix() / totpStep
	for _, step := range []int64{current, current - 1, current + 1} {
		if hmac.Equal([]byte(totpAt(key, step)), []byte(code)) {
			return step, true
		}
	}
	return 0, false
}

func totpURI(key []byte, email string) string {
	q := url.Values{"secret": {b32.EncodeToString(key)}, "issuer": {"Pili"}}
	return "otpauth://totp/" + url.PathEscape("Pili:"+email) + "?" + q.Encode()
}

// signToken makes the token a restaurant's API accepts (pili-api, docs/pili-app.md). It is valid for
// that restaurant only and never reaches a browser.
func signToken(key ed25519.PrivateKey, slug string, a *Account, now time.Time, life time.Duration) (string, error) {
	if slug == "" || a.ID == "" || a.Email == "" {
		return "", errors.New("incomplete token")
	}
	claims, err := json.Marshal(map[string]any{
		"iss": "pili-app", "aud": slug, "sub": a.ID, "email": a.Email, "given_name": a.Name, "family_name": "",
		"role": "admin", "iat": now.Unix(), "exp": now.Add(life).Unix(),
	})
	if err != nil {
		return "", err
	}
	enc := base64.RawURLEncoding
	body := enc.EncodeToString([]byte(`{"alg":"EdDSA","typ":"JWT"}`)) + "." + enc.EncodeToString(claims)
	return body + "." + enc.EncodeToString(ed25519.Sign(key, []byte(body))), nil
}
