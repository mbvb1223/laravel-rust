# Lesson 10: Feature tests, CI, fmt, clippy ✅

**Docs:** [testing.md — Making requests](../../../docs/testing.md#making-requests), [inertia.md — Testing pages](../../../docs/inertia.md#testing-pages), [testing.md — Refreshing the database](../../../docs/testing.md#refreshing-the-database)
**Commit:** `4beeafd` (test), `0913594` (clippy/rustfmt), `4fa7025` (moving CI)

## Goal
- A feature test for `/hello/{name}`.
- Lint/format tools in the image, and CI on GitHub that actually runs.

## What we did
| File | Change |
|---|---|
| `app/tests/hello.rs` (new) | test for the `Hello` page |
| `docker/dev/Dockerfile` | `RUN rustup component add clippy rustfmt` |
| `app/.github/workflows/ci.yml` → `.github/workflows/ci.yml` | moved to the repo root, runs inside `app/` |

```rust
use laravel::testing::prelude::*;

#[laravel::test]
async fn the_hello_page_greets_the_name_in_the_url(app: Application) {
    app.get("/hello/Khien")
        .await
        .assert_inertia()
        .component("Hello")
        .equals("name", "Khien");
}
```

```yaml
jobs:
    rust:
        defaults:
            run:
                working-directory: app
        steps:
            - uses: Swatinem/rust-cache@v2
              with:
                  workspaces: app
    frontend:
        defaults:
            run:
                working-directory: app
        steps:
            - uses: actions/setup-node@v7
              with:
                  cache-dependency-path: app/package-lock.json
```

## Key points
- **Tests:** each `#[laravel::test]` gets its own `Application` and its own DB, rolled back automatically afterwards (`refresh_database()` in `src/testing.rs`). `component("Hello")` also checks that `pages/Hello.tsx` exists.
- **Clippy** is a linter (like PHPStan/ESLint). It warns about code that compiles but could be better: needless `clone()`, `unwrap()` that may panic…
- **rustfmt** (`cargo fmt`) is a formatter (like Pint/Prettier). The app only changes `max_width = 120` in `rustfmt.toml`.
- **Unlike PHP:**

  | | PHP | Rust |
  |---|---|---|
  | Install | `composer require --dev` | `rustup component add` |
  | Lives in | the project's `vendor/bin` | the toolchain, shared machine-wide |

  Clippy uses `rustc`'s internal APIs, so it must match the compiler version exactly. That's why it isn't a crate and can't be declared in `Cargo.toml`.
- **`rust-toolchain.toml`** (`channel` + `components`) is the closest thing to `require-dev`. It's not used in this setup because components would be downloaded at runtime into `/usr/local/rustup`. That directory has no volume, so every `--rm` downloads them again, and `channel` would have to follow the image.
- **CI had never run:** GitHub only reads real files in `.github/workflows/` at the repo root. It doesn't read subdirectories, doesn't follow symlinks, and reusable workflows can't point into `app/` either.
- `working-directory` only applies to `run` steps. `uses:` actions need their own paths (`workspaces: app`, `cache-dependency-path`).
- GitHub can take a few minutes after a push to create the run. Commit `b7bceca` deliberately added blank lines to test it: CI failed at the `cargo fmt --check` step.
- After lesson 14 you decided not to write new tests, to focus on new concepts. Existing tests still have to pass to keep CI green.

## Handy commands
```bash
docker compose exec app cargo test
docker compose exec app cargo test --test hello
docker compose exec app cargo fmt            # fix formatting
docker compose exec app cargo fmt --check
docker compose exec app cargo clippy --all-targets -- -D warnings
docker compose exec app npm run types:check
docker compose exec app npm run check
gh run list -L 3
```
