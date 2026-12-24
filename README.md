# OpenBadminton

Build the public site and Linux x86-64 server from the repository root (tested with Node.js 26, npm and Go 1.27):

```sh
(cd frontend && npm ci --ignore-scripts && npm run build)
(cd backend && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -mod=readonly -trimpath -buildvcs=false -ldflags='-s -w' -o ../openbadminton ./cmd/openbadminton)
```

Outputs: `frontend/dist/` and `openbadminton`. The build does not include a database, runtime schemas, email credentials, portraits or recordings.

Run one instance with `-video=false -web frontend/dist -spec "$SPEC_DIR" -schema "$SIM_DIR"`. Supply the record schema under `schema/0.9.0/` in `SPEC_DIR`, and `sim.schema.json` plus its `examples/` in the simulation 0.1.0 directory. Provide a prepared PostgreSQL database (`OB_DATABASE_URL`, roles `ob_site` and `ob_api`), a private `OB_AUTH_SECRET`, and an HTTPS proxy preserving Host. Keep development mode off. For email login, set `OB_ACCOUNT_MODE=ses`, `OB_MAILER=ses`, the exact HTTPS `OB_ACCOUNT_ORIGIN`, a separate persistent `OB_ACCOUNT_SECRET`, and the SES sender, template, region and credentials externally. Use independent random secrets of at least 32 bytes each. Never commit secrets.
