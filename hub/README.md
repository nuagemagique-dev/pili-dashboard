# Pili app: the dashboard on app.getpili.be

One address and one set of accounts for the dashboards of every restaurant.

- `hub/` is a Go server: accounts, who may open which restaurant, and a relay to the API of each restaurant.
- `hub/web/` is the interface (Vue, built with Vite+): plain files the server hands out, no server rendering.

The Nuxt dashboard at the root of this repository stays in service at the restaurants' own addresses until this one
replaces it. The interface shares its pure helpers (`utils/`, `types/`) and nothing else.

## How it works

```
browser ── cookie ──> hub ── signed token ─────────> API of restaurant A ── database A
                       │  └───────────────────────> API of restaurant B ── database B
                       └── SQLite: accounts, access, sessions, journal
```

- The hub never opens a restaurant's database. It calls that restaurant's API with a token of a few minutes signed with its
  own key; the API accepts tokens made for its own restaurant only (`docs/pili-app.md` in pili-api).
- `/r/<slug>/…` is one restaurant. Every request checks that the account may open that restaurant.
- People sign in with a code sent by e-mail; there are no passwords. A second code from an authenticator app is
  optional for restaurants and required for super admins.
- Super admins see every restaurant, read only. "Edit" opens one restaurant for changes for 30 minutes and is written
  to the journal.
- The page listens to `/r/<slug>/live` (server-sent events). An event only says what kind of thing changed; the page
  then asks again, and asks everything again after a lost connection, so no order is missed.

## Settings

| Variable | Meaning |
| --- | --- |
| `HUB_PUBLIC_URL` | Address people open, `https://…` (`http://localhost:…` is allowed for development) |
| `HUB_SECRET`, `HUB_SIGNING_KEY` | 32 random bytes each, base64. Make both with `hub keys`. Keep them secret |
| `HUB_SUPER_ADMINS` | E-mail addresses, separated by commas |
| `HUB_RESTAURANTS` | File listing the restaurants (`restaurants.json` made in pili-infra). Read at start |
| `HUB_DB` | SQLite file. Back it up: it holds the accounts |
| `HUB_WEB` | Folder of the built interface |
| `HUB_ADDR` | Address to listen on, `:8080` |
| `HUB_CLIENT_IP_HEADER` | Header in which the proxy in front puts the visitor's address, for the sign-in limits. Set it only when nobody can reach the hub without that proxy |
| `HUB_MAIL_FROM`, `SCW_SECRET_KEY`, `SCW_DEFAULT_PROJECT_ID`, `SCW_REGION` | Scaleway Transactional Email |
| `HUB_MAIL=log` | No e-mail: codes go to the log. Never where strangers can read the log |

Commands: `hub keys` makes the two keys, `hub public-key` prints the key each restaurant's API needs
(`PILI_APP_PUBLIC_KEY`), `hub reset-totp <e-mail>` lets a super admin who lost their phone enrol a new one.

To add a restaurant: add it to the list, set `PILI_APP_PUBLIC_KEY` and `PILI_APP_RESTAURANT` on its API, restart the
hub, then invite its people from the "Personnes" page.

## Development

```bash
cd hub/web && pnpm install && pnpm build   # the interface, into dist/
cd .. && go run . keys                     # put the result in the environment
HUB_PUBLIC_URL=http://localhost:8080 HUB_SUPER_ADMINS=you@example.com HUB_WEB=web/dist \
  HUB_RESTAURANTS=restaurants.json go run .
cd web && pnpm dev                         # live reload on :5173, requests go to :8080
```

Checks: `go vet ./... && go test ./...` in `hub/`; `pnpm check && pnpm typecheck && pnpm test` in `hub/web/`.

Image: `docker build -f hub/Dockerfile .` from the root of the repository; with `--target checks` it runs every check above
instead, as CI does.

## Interface rules

- Designed for a phone first (390 px), then tablet, then desktop. Buttons are at least 44 px high on touch screens.
- Texts are in `web/src/locales/*.json`, the same keys in the four languages (a test checks it).
- The Content-Security-Policy refuses inline scripts and `style="…"` in the HTML. Vue's `:style` works.
- Figures come from the `online…` queries of the API, which only know online orders. A difference is shown only when it is
  more than chance; the API decides (`docs/onlinestats.md` in pili-api).
- GraphQL operations carry the `/* GraphQL */` mark so that CI checks them against the API's schema.
