# Coolify deploy checklist (OpsDeck)

Server hardening + Coolify install: **you do on the VPS**. This doc is only what to fill in Coolify for the **API** and **Web** resources after the git repo is connected.

Suggested domains (adjust to your DNS):

| Service | Domain example |
|---------|----------------|
| Web     | `https://app.opsdeck.pk` |
| API     | `https://api.opsdeck.pk` |

---

## 1) API resource (`apps/api`)

| Field | Value |
|-------|--------|
| Resource type | Application (Dockerfile) |
| Repository | This git repo |
| Branch | your deploy branch (e.g. `main`) |
| **Base Directory** | `apps/api` |
| **Build Pack** | Dockerfile |
| Dockerfile location | `Dockerfile` (relative to base dir) |
| **Port** | `5000` (container) → map publicly via Coolify HTTPS |
| Healthcheck path | `/health` (or `/api/v1/health`) |
| Domains | `api.opsdeck.pk` |

`apps/api` is **standalone** (no `@repo/...` workspace imports). Keep Base Directory as `apps/api` and commit `apps/api/package-lock.json` so the image runs `npm ci --omit=dev`. Do **not** put secrets (`REDIS_PASSWORD`, `AWS_*`, JWTs) in the Dockerfile — only Coolify runtime env.

### API environment variables (Coolify → Environment)

Required:

- `NODE_ENV=production`
- `PORT=5000`
- `MONGODB_URI`
- `SUPERADMIN_DATABASE_NAME`
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `JWT_ACCESS_EXPIRY=15m`
- `JWT_REFRESH_EXPIRY=7d`
- `FRONTEND_URL=https://app.opsdeck.pk`

Usually required:

- `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` (if Redis is a Coolify service, use the internal hostname Coolify shows)
- `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` / `EMAIL_FROM`
- Object storage (AWS S3 **or** Cloudflare R2 — keep `AWS_*` names):
  - `AWS_ACCESS_KEY_ID` — R2 Access Key ID (from **R2 → Manage R2 API Tokens**, not `cfat_` account tokens)
  - `AWS_SECRET_ACCESS_KEY` — R2 Secret Access Key
  - `AWS_REGION` — `auto` for R2 (API forces `auto` when `AWS_ENDPOINT` is an R2 URL)
  - `AWS_S3_BUCKET_NAME` — your R2 bucket name (also set `AWS_S3_BUCKET` to the same value if both exist)
  - `AWS_ENDPOINT` — `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`
  - Document uploads now go **API → R2** (multipart `/documents/upload`), so browser CORS is not required for HR docs. Company logos use the same server path (`companies/<slug>/branding/...`). If R2 keys/endpoint are wrong, files fall back to the API container disk at `public/uploads/` and **will not appear in the R2 dashboard**.
  - **R2 bucket CORS** (only needed for legacy browser→R2 presigned PUTs / downloads in some flows). `AllowedHeaders` must allow `Content-Type` (or `*`):
    ```json
    [
      {
        "AllowedOrigins": ["https://opsdeck.devstags.com", "http://localhost:5173"],
        "AllowedMethods": ["GET", "PUT", "HEAD"],
        "AllowedHeaders": ["*"],
        "ExposeHeaders": ["ETag"],
        "MaxAgeSeconds": 3600
      }
    ]
    ```

Do **not** set `CONFIRM_SUPERADMIN_SEED` / `CONFIRM_SUPERADMIN_PASSWORD_RESET` in steady production.

Names-only template: `apps/api/.env.example`.

---

## 2) Web resource (`apps/web`)

| Field | Value |
|-------|--------|
| Resource type | Application (Dockerfile) |
| Repository | Same git repo |
| Branch | same as API |
| **Base Directory** | `.` (repository root — needed for `@repo/ui` / packages) |
| **Build Pack** | Dockerfile |
| Dockerfile location | `apps/web/Dockerfile` |
| **Port** | `80` |
| Domains | `app.opsdeck.pk` |

### Web build-time env (must be available during image build)

| Name | Example |
|------|---------|
| `VITE_API_URL` | `https://api.opsdeck.pk/api/v1` |

In Coolify, set this as a **Dockerfile build argument** named `VITE_API_URL` (and/or build-time env). The web Dockerfile declares `ARG VITE_API_URL` + `ENV VITE_API_URL`, then fails the build if the value is missing or not present in the compiled JS. Vite embeds `VITE_*` at build time — after changing it, **rebuild** the web image.

Install is scoped to `web` + `@repo/ui` only (not `apps/api` / Expo mobile).

- Local build command: `npm run build` (or `npm run build:prod`) inside `apps/web`
- Output folder: `apps/web/dist`
- SPA refresh: nginx `try_files` in `apps/web/nginx.conf` serves `index.html` for `/privacy`, `/delete-account`, etc.

---

## 3) DNS / TLS

1. Point `app` and `api` A/AAAA records to the VPS.
2. Let Coolify issue certificates for both domains.
3. Confirm:
   - `https://api.opsdeck.pk/health` → JSON with `database.connected: true`
   - `https://app.opsdeck.pk/privacy` loads (and still loads after browser refresh)
   - `https://app.opsdeck.pk/delete-account` loads after refresh

---

## 4) Mobile (later)

EAS production profile reads `EXPO_PUBLIC_API_URL` (see `apps/mobile/eas.json`). Set it to the same public API base as web, including `/api/v1`.

---

## 5) Secrets rotation

See [SECRETS_ROTATION.md](./SECRETS_ROTATION.md). Because `.env` was previously committed, rotate every secret that ever lived in git before production traffic.
