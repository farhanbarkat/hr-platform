# Secrets rotation (after `.env` was in git)

Treat every secret that ever appeared in git history as **compromised**. Generate new values, put them only in Coolify (or a secrets manager), never commit them.

Run these on your **local Windows PowerShell** (or WSL). Do not paste real values into chat or into the repo.

---

## Quick generators (PowerShell)

```powershell
# 48-byte URL-safe secret (JWT, general)
[Convert]::ToBase64String((1..48 | ForEach-Object { Get-Random -Maximum 256 }) -as [byte[]]).TrimEnd('=')

# Hex secret (64 chars)
-join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })
```

Or with OpenSSL (if installed):

```powershell
openssl rand -base64 48
openssl rand -hex 32
```

---

## Rotate each secret

| Secret | How to generate a new value | After rotate |
|--------|-----------------------------|--------------|
| `JWT_ACCESS_SECRET` | `openssl rand -base64 48` | All users must sign in again (access tokens invalid). |
| `JWT_REFRESH_SECRET` | `openssl rand -base64 48` (different from access) | Refresh sessions die; force re-login. |
| `JWT_ACCESS_EXPIRY` | Keep `15m` unless you intentionally change policy | Soft restart API. |
| `JWT_REFRESH_EXPIRY` | Keep `7d` unless policy change | Soft restart API. |
| `MONGODB_URI` | From MongoDB Atlas / self-hosted: create a **new DB user password**, update URI | Redeploy API; old URI user should be disabled. |
| `SUPERADMIN_DATABASE_NAME` | Usually unchanged (db name), not a secret | — |
| `SUPERADMIN_EMAIL` | New admin email if the old one leaked in git | Update Coolify env; re-seed only if no SUPER_ADMIN exists. |
| `SUPERADMIN_PASSWORD` | Long random password: `openssl rand -base64 24` | Use `reset:superadmin-password` with `CONFIRM_SUPERADMIN_PASSWORD_RESET=true` **once**, then unset the confirm flag. |
| `SMTP_USER` / `SMTP_PASS` | Rotate at your mail provider (App Password / SMTP password) | Update Coolify; send a test invite email. |
| `EMAIL_FROM` | Not secret; verify domain/SPF still match | — |
| `REDIS_PASSWORD` | New Redis password in Coolify Redis service / provider | Update API env to match; restart API workers. |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | IAM → create new access key → **deactivate old key** | Update Coolify; test upload/download. |
| `AWS_S3_BUCKET_NAME` / `AWS_S3_BUCKET` / `AWS_REGION` | Not always secret; keep consistent | — |
| `FRONTEND_URL` | Not a secret; must match the live web origin | Redeploy API for CORS/cookies. |
| `VITE_API_URL` | Not a secret; rebuild **web** image after change | Coolify rebuild web. |
| `EXPO_PUBLIC_API_URL` | Not a secret; rebuild EAS production app after change | New mobile binary / OTA if configured. |

---

## Recommended order

1. Generate new JWT secrets → set in Coolify API → redeploy API.
2. Rotate MongoDB user password → update `MONGODB_URI` → redeploy API → confirm `/health` `database.connected`.
3. Rotate Redis password → update API → redeploy.
4. Rotate SMTP app password → update API → test email.
5. Create new AWS key → update API → disable old key.
6. Reset Super Admin password with the guarded script if `SUPERADMIN_PASSWORD` was ever in git.
7. Rebuild web with final `VITE_API_URL`.
8. Set mobile `EXPO_PUBLIC_API_URL` and cut a production EAS build.

---

## Git hygiene

- `.env` is gitignored and was removed from the tree in Phase 0.
- If the old `.env` still exists in **git history**, consider history rewrite or treat the repo as public for secret purposes (rotation is mandatory either way).
- Keep using `apps/api/.env.example` and `apps/web/.env.example` as name-only templates.
