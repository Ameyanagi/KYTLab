# KYTLab deployment guide

KYTLab is designed to run behind one HTTPS origin. Route `/api/*`, `/healthz`, `/readyz`, and WebSocket upgrades to the Elysia API; serve every other path from the web container. Keeping one public origin gives Better Auth same-site cookies and avoids cross-site cookie dependencies.

## Required services

- PostgreSQL 15 or newer with durable storage and automated backups.
- Redis with persistence for rate limits, distributed locks, realtime pub/sub, and expiring presence.
- S3-compatible object storage. The included Compose stack uses MinIO; AWS S3 can use workload credentials instead of static keys.
- Direct outbound HTTPS access to the OpenAI API when AI and image features are enabled.

`/healthz` is a public process liveness probe. `/readyz` checks PostgreSQL, Redis, and object/local storage and returns `503` if a required dependency is unavailable. Do not route traffic until readiness passes.

## Environment

Copy `.env.example` only for local development. Production secrets belong in the platform secret manager, not an image, manifest, or source file.

The API validates the full environment before it starts. `DATABASE_URL`, `REDIS_URL`, `WEB_ORIGIN`, `BETTER_AUTH_URL`, and a `BETTER_AUTH_SECRET` of at least 32 characters are mandatory. `WEB_ORIGIN` is a comma-separated allowlist of exact `http` or `https` origins. Generate the auth secret with a cryptographically secure generator, for example:

```bash
openssl rand -base64 48
```

Set `BETTER_AUTH_URL` to the public application origin when the reverse proxy exposes the API under that same origin. Production enables secure auth cookies automatically. The cookie prefix is `kytlab`.

Direct OpenAI is the only supported provider in this build. Defaults are `OPENAI_TEXT_MODEL=gpt-5.6-luna`, `OPENAI_IMAGE_MODEL=gpt-image-2`, and `OPENAI_STORE_RESPONSES=false`. Model IDs remain configurable and validated as non-empty values. With no `OPENAI_API_KEY`, the API boots but AI/image endpoints return an explicit unavailable response; no canned provider result is shown.

For AWS S3, set `S3_BUCKET` and `S3_REGION`; omit `S3_ENDPOINT`. Prefer workload identity and omit static keys. For MinIO, set the bucket, endpoint, region, access key, and secret key. Leaving `S3_BUCKET` empty selects local `STORAGE_DIR`, which is suitable only with a durable single-writer volume.

## Container deployment

Build from the repository root:

```bash
docker build -f apps/api/Dockerfile -t registry.example/kytlab-api:$VERSION .
docker build -f apps/web/Dockerfile -t registry.example/kytlab-web:$VERSION .
```

The API image runs as the unprivileged `bun` user. The web image serves the SPA through nginx on port 3000 and proxies API/WebSocket traffic to a service named `api`. Adapt `deploy/nginx/default.conf` when the platform uses an ingress or service mesh for routing.

Apply migrations as a separate, one-shot release job before rolling out API replicas:

```bash
docker run --rm --env-file /run/secrets/kytlab.env registry.example/kytlab-api:$VERSION \
  bun x prisma migrate deploy
```

Do not run `prisma migrate dev` in production. After migrations succeed, roll out API instances and wait for `/readyz`; then roll out the web instances. A failed migration must stop the release.

## Compose verification stack

The default command starts PostgreSQL, Redis, MinIO, and creates the object bucket:

```bash
bun run docker:up
```

Local Bun development continues to use local filesystem storage unless S3 variables are added to `.env`. To exercise the complete container topology, including the migration job, API, and web proxy:

```bash
BETTER_AUTH_SECRET="$(openssl rand -base64 48)" bun run docker:up:app
docker compose --profile app ps
curl --fail http://127.0.0.1:3000/readyz
```

The Compose credentials and host ports are development defaults only. Never expose the database, Redis, MinIO console, or MinIO API publicly in production.

## Scenario library images

The idempotent database seed installs seven curated scenarios that reference pre-generated,
version-controlled WebP assets. They are immediately available and do not invoke a paid provider.
The optional image seed is only needed for custom curated records without an `imageUrl`; it skips
existing images, retries transient provider failures with bounded backoff, writes unique
`scenario-<id>.png` objects, and updates the scenario only after storage succeeds:

```bash
bun run db:seed
bun run db:seed:images # optional; may incur provider cost
```

Automated tests never run the paid image command or contact the provider.

## Operational controls

- Back up PostgreSQL and object storage, and regularly test restoration together because database records reference stored images.
- Treat Redis as recoverable coordination state, but enable persistence to reduce disruption during failover.
- Restrict database, Redis, and object-storage network access to application and migration workloads.
- Terminate TLS at the ingress and forward `Host`, `X-Forwarded-For`, and `X-Forwarded-Proto`.
- Set request-body limits and preserve WebSocket upgrades. The bundled nginx config uses a 2 MB API limit and extended WebSocket/read timeouts.
- Collect structured application logs and alert on readiness failures, image-job failures, OpenAI 429/5xx rates, latency, and spend.
- Use immutable image tags, vulnerability scanning, non-root execution, disruption budgets, and at least two API replicas for production availability.
- Run `bun run db:deploy`, `bun run format:check`, `bun run lint`, `bun run typecheck`, `bun run test`, `bun run build`, and the Playwright suite in CI before release.

Durable server-generated PDFs are not part of this build. Reports use the browser print dialog. The PWA provides an offline shell only; collaborative edits require a live connection and are not queued offline.
