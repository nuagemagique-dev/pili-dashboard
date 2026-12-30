package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"
)

// MailConfig holds the Scaleway Transactional Email settings.
type MailConfig struct{ From, SecretKey, ProjectID, Region string }

func (m MailConfig) enabled() bool { return m.From != "" && m.SecretKey != "" && m.ProjectID != "" }

// Mailer sends one plain e-mail.
type Mailer interface {
	Send(ctx context.Context, to, subject, text string) error
}

func newMailer(c MailConfig) Mailer {
	if c.enabled() {
		return &scaleway{c, &http.Client{Timeout: 15 * time.Second}, "https://api.scaleway.com"}
	}
	return logMailer{}
}

// logMailer is for a test server without e-mail: whoever can read the log can sign in.
type logMailer struct{}

func (logMailer) Send(_ context.Context, to, subject, text string) error {
	slog.Info("e-mail not sent (no e-mail settings)", "to", to, "subject", subject, "text", text)
	return nil
}

type scaleway struct {
	c    MailConfig
	http *http.Client
	base string
}

func (s *scaleway) Send(ctx context.Context, to, subject, text string) error {
	type address struct {
		Email string `json:"email"`
		Name  string `json:"name,omitempty"`
	}
	body, err := json.Marshal(map[string]any{
		"from": address{s.c.From, "Pili"}, "to": []address{{Email: to}},
		"subject": subject, "text": text, "project_id": s.c.ProjectID,
	})
	if err != nil {
		return err
	}
	url := s.base + "/transactional-email/v1alpha1/regions/" + s.c.Region + "/emails"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Auth-Token", s.c.SecretKey)
	resp, err := s.http.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode/100 != 2 {
		why, _ := io.ReadAll(io.LimitReader(resp.Body, 500))
		return fmt.Errorf("scaleway answered %d: %s", resp.StatusCode, why)
	}
	return nil
}

var langs = []string{"fr", "nl", "en", "zh"}

// The texts of the two e-mails: subject, then body. The code stays out of the subject, which phones
// show on a locked screen.
var codeMail = map[string][2]string{
	"fr": {"Votre code de connexion Pili", "Votre code de connexion : %s\n\nIl est valable 10 minutes. Ne le donnez à personne, même à Pili.\nVous n'avez rien demandé ? Ignorez cet e-mail.\n"},
	"nl": {"Uw aanmeldcode voor Pili", "Uw aanmeldcode: %s\n\nDe code is 10 minuten geldig. Geef ze aan niemand, ook niet aan Pili.\nNiets gevraagd? Negeer deze e-mail.\n"},
	"en": {"Your Pili sign-in code", "Your sign-in code: %s\n\nIt is valid for 10 minutes. Give it to nobody, not even Pili.\nYou did not ask for it? Ignore this e-mail.\n"},
	"zh": {"您的 Pili 登录验证码", "您的登录验证码：%s\n\n10 分钟内有效。请勿告诉任何人，包括 Pili。\n如果不是您本人操作，请忽略此邮件。\n"},
}

var inviteMail = map[string][2]string{
	"fr": {"Votre accès au dashboard Pili", "Bonjour,\n\nVous avez maintenant accès au dashboard de : %s\n\nOuvrez %s et entrez cette adresse e-mail. Vous recevrez un code, il n'y a pas de mot de passe.\n\nPili\n"},
	"nl": {"Uw toegang tot het Pili-dashboard", "Hallo,\n\nU hebt nu toegang tot het dashboard van: %s\n\nOpen %s en vul dit e-mailadres in. U krijgt een code, er is geen wachtwoord.\n\nPili\n"},
	"en": {"Your access to the Pili dashboard", "Hello,\n\nYou now have access to the dashboard of: %s\n\nOpen %s and enter this e-mail address. You will get a code, there is no password.\n\nPili\n"},
	"zh": {"您的 Pili 管理后台访问权限", "您好，\n\n您现在可以访问以下餐厅的管理后台：%s\n\n请打开 %s 并输入此邮箱地址。您会收到验证码，无需密码。\n\nPili\n"},
}

func mailText(texts map[string][2]string, lang string, args ...any) (subject, text string) {
	t, ok := texts[lang]
	if !ok {
		t = texts["fr"]
	}
	return t[0], fmt.Sprintf(t[1], args...)
}

func splitList(s string) []string {
	if s == "" {
		return []string{}
	}
	return strings.Split(s, ",")
}
