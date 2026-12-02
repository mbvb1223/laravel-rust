# Lesson 2: Dev image with Rust, Node, Laravel CLI ✅

**Docs:** [installation.md — Installing the Laravel CLI](../../../docs/installation.md#installing-the-laravel-cli), [development.md](../../../docs/development.md#running-your-application-locally)
**Commit:** `3fa2fff` (Setup Docker)

## Goal
- The whole toolchain lives in Docker; nothing is installed on your machine.
- The `app` service has Rust, Node, npm, and the `laravel` command.

## What we did
| File | Change |
|---|---|
| `docker/dev/Dockerfile` | base `rust:1-trixie`, Node copied from `node:24-trixie-slim`, Laravel CLI installed |
| `docker-compose.yml` | new `app` service (`build: docker/dev`, repo mounted at `/workspace`) |

```dockerfile
FROM node:24-trixie-slim AS node

FROM rust:1-trixie

COPY --from=node /usr/local/bin/node /usr/local/bin/
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

RUN curl -fsSL https://laravel.com/install.sh \
    | LARAVEL_CLI_UNMANAGED_INSTALL=/usr/local/bin sh

WORKDIR /workspace
```

## Key points
- **Why Node is needed:**
  - `laravel new --rust` runs `npm install`, and the Rust flavor has no `--no-node` option.
  - `laravel dev` is really `npm run dev`.
  - The default frontend is Inertia + React + Tailwind, which needs Vite.
- **Why Rust and Node share one container:** `laravel dev` uses `nodemon` (Node) to run `cargo run` (Rust). Node in one container can't call `cargo` in another. Production still splits them: Node is only used in the asset build stage.
- **Node comes from the `node:24` image:** Debian's apt only has Node v20, below what Laravel requires.
- **What the Laravel CLI does:**

  | Command | PHP equivalent |
  |---|---|
  | `laravel new app --rust` | `laravel new` (installer) |
  | `laravel migrate`, `laravel route:list` | `php artisan migrate`, … |
  | `laravel dev` | `composer run dev` |

  Commands like `migrate` are built into the app's binary. The CLI is just a wrapper, so `cargo run -- route:list` works too. Only `laravel new` has no substitute.
- **`LARAVEL_CLI_UNMANAGED_INSTALL=/usr/local/bin`:** this variable comes from cargo-dist (named after the pattern `<APP>_UNMANAGED_INSTALL`); the Laravel docs don't mention it. It does 3 things:
  - installs the binary into `/usr/local/bin` (already on the PATH) instead of `~/.laravel/bin`
  - doesn't edit `~/.profile`, because the shells of `RUN` and `docker compose run` don't read that file
  - doesn't install the self-updater. To upgrade, rebuild the image.
- Clippy and rustfmt are added to the image in [lesson 10](10-test-va-ci.md).

## Handy commands
```bash
docker compose build app
docker compose run --rm app laravel --version
docker compose run --rm app sh -c 'rustc --version; node --version; npm --version'
```
