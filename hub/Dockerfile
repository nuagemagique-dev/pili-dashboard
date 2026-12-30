# The server of app.getpili.be with its interface. Build from the root of the repository, which holds the
# helpers the interface shares with the dashboard (utils/, types/):
#   docker build -f hub/Dockerfile -t pili-app .
#   docker build -f hub/Dockerfile --target checks .    (every check, no image)
FROM --platform=$BUILDPLATFORM node:24.24-slim AS web-source
RUN npm install -g pnpm@12.15.0
WORKDIR /src/hub/web
COPY hub/web/package.json hub/web/pnpm-lock.yaml hub/web/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY utils /src/utils
COPY types /src/types
COPY hub/web ./

FROM web-source AS web-checks
RUN pnpm run check && pnpm run typecheck && pnpm run test && touch /web-ok

FROM web-source AS web
RUN pnpm exec vp build

FROM --platform=$BUILDPLATFORM golang:1.27.5-alpine AS server-source
WORKDIR /src
COPY hub/go.mod hub/go.sum ./
RUN go mod download
COPY hub/*.go ./

FROM server-source AS server-checks
RUN test -z "$(gofmt -l .)" && go vet ./... && go test ./... && touch /server-ok

FROM server-source AS server
ARG TARGETOS TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags='-s -w' -o /hub . \
    && mkdir /data

FROM scratch AS checks
COPY --from=web-checks /web-ok /
COPY --from=server-checks /server-ok /

# No shell and no package manager; certificates and time zones are in the image.
FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=server /hub /hub
COPY --from=web /src/hub/web/dist /web
COPY --from=server --chown=65532:65532 /data /data
ENV HUB_ADDR=:8080 HUB_DB=/data/hub.db HUB_WEB=/web HUB_RESTAURANTS=/etc/hub/restaurants.json
VOLUME /data
EXPOSE 8080
ENTRYPOINT ["/hub"]
