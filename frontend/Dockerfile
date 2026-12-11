# The website, built here and served by Caddy, which also hands the reading
# service's calls (<site>/api/...) to the "api" container. docker-compose.yml
# builds it with the settings from the .env file next to it.

# ── 1. Build ────────────────────────────────────────────────────────────────
FROM node:20-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .

# BASE_PATH: "/" when the site has its own address, or its folder, e.g. "/inscriptions/"
# SITE_URL:  its full public address (link previews, sitemap), e.g. https://inscriptions.cict.in
ARG BASE_PATH=/
ARG SITE_URL=
# APP_VERSION: shown with browser error reports (optional; else the build's date)
ARG APP_VERSION=
# the reading service is called at <BASE_PATH>api on the same address
RUN B="/$(printf '%s' "$BASE_PATH" | sed 's#^/*##; s#/*$##')/" && B="$(printf '%s' "$B" | sed 's#^//$#/#')" \
    && echo "Building for the folder $B" \
    && BASE_PATH="$B" SITE_URL="$SITE_URL" APP_VERSION="$APP_VERSION" VITE_BACKEND_URL="${B}api" npm run build \
    && mkdir -p "/out$B" && cp -r dist/. "/out$B"

# ── 2. Serve ────────────────────────────────────────────────────────────────
FROM caddy:2
COPY --from=build /out /srv
# deploy/Caddyfile is mounted by docker-compose.yml, so it can be changed without a rebuild
