# OpenBadminton

Build the public site and Linux x86-64 server from the repository root (tested with Node.js 26, npm and Go 1.27):

```sh
(cd frontend && npm ci --ignore-scripts && npm run build)
(cd backend && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -mod=readonly -trimpath -buildvcs=false -ldflags='-s -w' -o ../openbadminton ./cmd/openbadminton)
```

Outputs: `frontend/dist/` and `openbadminton`. The build does not include a database, runtime schemas, email credentials, portraits or recordings.

Run one instance with `-video=false -web frontend/dist -spec "$SPEC_DIR" -schema "$SIM_DIR"`. Supply the record schema under `schema/0.9.0/` in `SPEC_DIR`, and `sim.schema.json` plus its `examples/` in the simulation 0.1.0 directory. Provide a prepared PostgreSQL database (`OB_DATABASE_URL`, roles `ob_site` and `ob_api`), a private `OB_AUTH_SECRET`, and an HTTPS proxy preserving Host. Keep development mode off. For email login, set `OB_ACCOUNT_MODE=ses`, `OB_MAILER=ses`, the exact HTTPS `OB_ACCOUNT_ORIGIN`, a separate persistent `OB_ACCOUNT_SECRET`, and the SES sender, template, region and credentials externally. Use independent random secrets of at least 32 bytes each. Never commit secrets.

## Persistent website sign-in

Email login requires `OB_ACCOUNT_SESSION_DB`, an absolute SQLite file path on a dedicated local persistent volume. Mount the **directory**, not a single file, outside the release, static assets, recordings and records database. Use one server and a private directory owned by the service user (0700). Keep the path, origin and account secret stable across builds.

For a **new** installation or the first migration from in-memory sign-in, run `go run ./cmd/init-account-sessions` from `backend` once as the service user with the session path, origin and secret set. Alternatively build that command for the deployment architecture and run it separately. Never auto-initialize during startup or deployment. The initializer refuses existing files. The server requires an initialized, writable, private (0600) database of the expected format and binding. If unavailable, stop the rollout and check the original volume. Do not restore an older session snapshot: it may undo sign-outs.

The first migration requires signing in again. Thereafter sessions last seven days from sign-in, not from the last restart. Email verification codes remain in memory. Treat the directory as private account data: it holds email addresses, expiry times and token digests, not raw cookies. Expired sessions are never accepted and are pruned on successful sign-in. Do not include the directory in builds, public files or logs.
