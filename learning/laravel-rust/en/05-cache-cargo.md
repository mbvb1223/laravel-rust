# Lesson 5: Cache Cargo with volumes ✅

**Docs:** [development.md — The shared build cache](../../../docs/development.md#the-shared-build-cache), [development.md — Managing Cargo build artifacts](../../../docs/development.md#managing-cargo-build-artifacts-and-disk-space)
**Commit:** `662fc2d`

## Goal
- `docker compose run --rm …` no longer re-downloads crates and recompiles from scratch every time.

## What we did
| File | Change |
|---|---|
| `docker-compose.yml` | `cargo-registry` and `cargo-build` volumes for the `app` service |

```yaml
  app:
    volumes:
      - .:/workspace
      - cargo-registry:/usr/local/cargo/registry
      - cargo-build:/usr/local/cargo/build

volumes:
  cargo-registry:
  cargo-build:
  postgres:
```

| Volume | Path in the container | Contents |
|---|---|---|
| `cargo-registry` | `/usr/local/cargo/registry` | downloaded crate sources |
| `cargo-build` | `/usr/local/cargo/build` | intermediate build output |

## Key points
- **Why it was slow:** both directories live in the container's filesystem. `--rm` removes the container after each command, taking both with it.
- **Build output is not in `app/target`:** `app/.cargo/config.toml` sets
  ```toml
  [build]
  build-dir = "{cargo-cache-home}/build/laravel-rust"
  ```
  So intermediate files go to `$CARGO_HOME/build/…` (`/usr/local/cargo/build`), shared by all apps on the same machine.
- PHP equivalent: like caching Composer's `vendor/`, except here the compile output is cached too.
- The first build after adding the volumes is still slow, because the cache has to be filled. From the second run on it's nearly instant.

## Handy commands
```bash
time docker compose run --rm app laravel route:list   # run twice to compare
docker volume ls | grep laravel-rust
docker volume rm laravel-rust_cargo-build              # delete the build cache to free disk space
```
