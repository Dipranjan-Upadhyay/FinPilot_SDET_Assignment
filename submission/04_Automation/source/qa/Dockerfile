# ── FinPilot QA runner ───────────────────────────────────────────────────────
# Everything .github/workflows/qa.yml needs, in one image: Node 22 + pnpm, the full
# workspace (dev deps, for lint/type-check/unit/e2e/migrate/seed), python3 (oracle),
# psql (SQL assertions, import checks) and Playwright Chromium (UI E2E).
#
# Not meant to be run on its own: use the `qa` service in docker-compose.yml, which
# wires it to the postgres/api/web containers:
#   docker compose --profile qa build
#   docker compose --profile qa run --rm qa            # gate + known-defects (default)
#   docker compose --profile qa run --rm qa gate       # PR gate only
# See qa/scripts/docker-qa.sh for the modes.
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      bash ca-certificates curl python3 postgresql-client socat \
 && rm -rf /var/lib/apt/lists/*

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV npm_config_store_dir=/pnpm/store
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV NEXT_TELEMETRY_DISABLED=1
ENV CI=1
RUN corepack enable && corepack prepare pnpm@11.10.0 --activate

WORKDIR /repo

# Manifests first so the dependency layers are cached across source edits
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY qa/package.json ./qa/

RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

# Chromium matching the pinned @playwright/test version, plus its OS libraries
RUN pnpm --filter @finpilot/qa exec playwright install --with-deps chromium \
 && rm -rf /var/lib/apt/lists/*

COPY . .
# Clones made on Windows before .gitattributes existed may carry CRLF shell scripts
RUN find qa -name '*.sh' -exec sed -i 's/\r$//' {} + \
 && pnpm --filter @finpilot/shared build

ENTRYPOINT ["bash", "qa/scripts/docker-qa.sh"]
CMD ["all"]
