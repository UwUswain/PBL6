# Browser checks

Checks that drive the built web app in a real browser (Edge or Chrome, headless, over the DevTools protocol; no npm packages). They need the running app, so they are **not part of CI** (see #27). Run them before a release and after changes to the viewer, the study page, saving or sessions.

**Every suite starts an AI run in its setup.** Run them only on the stub stack below: same images, own database, and a worker whose model is replaced by a fixed blob (`stub_worker.py`). Against an app with a real model they would run inference and write test patients into its database. `suites.mjs` refuses port 8080 unless `ALLOW_REAL_AI=1`.

| Suite | What it checks | Checks (last run) |
|---|---|---|
| `smoke` | the production build loads; brush outline, no console errors | 8 |
| `workspace` | workspace presets, resizing, Custom: reading state, version and drawing never change | 52 |
| `dual` | two-pane layout: same size, linked crosshair, pan, zoom, W/L, mirror, mask toggle | 42 |
| `float` | floating panels with a real mouse (#12) | 89 |
| `savefail` | saving a drawing with no network, server errors, lost answers: nothing lost, no duplicate (#14) | 20 |
| `status` | study status after each step, review list, tag on the page (#18) | 10 |
| `portal` | patient portal shows only the approved version, nothing before approval (B-safety) | 14 |
| `tabs.mjs` | tabs of one browser renewing the session; sign-out, disabled account, another account (#25, #37) | 7 groups |

Last full run of the seven suites: 16 Dec, all passed, on the stub stack, from a copy outside the repository (before #36 and #37). `tabs.mjs` was used for #37. They have not been run from this folder yet.

## Needs

- Docker Desktop, Node.js 22 or newer (built-in `fetch` and `WebSocket`), Edge or Chrome
- A local copy of ISLES-2022 (only case `sub-strokecase0002`, read by `seed.mjs`; MRI files never go into the repository)
- About 3 GB of free RAM. Run one suite at a time.

## Set up the stub stack (once)

In `webapp/`:

1. Create `e2e/.env` (ignored by git) with your own values:
   ```
   POSTGRES_PASSWORD=<any>
   BOOTSTRAP_ADMIN_PASSWORD=<at least 12 characters, not containing the username>
   ```
2. Start it: `docker compose -f docker-compose.yml -f e2e/stub.yml --env-file e2e/.env up -d --build`. It is the project `pbl6-e2e` on http://127.0.0.1:8091, separate from any other stack on the machine.
3. Sign in once as `admin` at http://127.0.0.1:8091 and change the password when asked. Use the new one as `PBL6_ADMIN_PW` below.
4. From the repository root, create the doctor accounts and the patient `ISLES0002`:
   ```
   PBL6_ADMIN_PW=... PBL6_USER=doc.e2e PBL6_USER2=doc2.e2e PBL6_PW=<at least 12 characters, not containing the username> ISLES_DIR=data/raw/ISLES-2022 node webapp/e2e/seed.mjs
   ```
   It is safe to run again.

## Run

From the repository root, with the same variables:

```
PBL6_USER=doc.e2e PBL6_PW=... node webapp/e2e/suites.mjs smoke
PBL6_USER=doc.e2e PBL6_USER2=doc2.e2e PBL6_PW=... PBL6_ADMIN_PW=... node webapp/e2e/tabs.mjs 8091
```

Each line prints `PASS` or `FAIL` per check and ends with `<suite>: n/m passed`; the exit code is 0 only if all passed. Screenshots of failures go to `webapp/e2e/shots/`.

Options: `WEB` (default `http://127.0.0.1:8091`), `BROWSER` (path to the browser; default Edge on Windows), `HEADFUL=1` (show the window), `SOFT=1` (software WebGL), `PROFILE` (browser profile name under `webapp/e2e/.profile/`). `tabs.mjs` puts a proxy on port 8095 between the tabs and the stack.

Test data: each run adds patients `ZZTEST-*` on the stub stack. Stop the stack with `docker compose -p pbl6-e2e stop`; its data stays in its own volumes.
