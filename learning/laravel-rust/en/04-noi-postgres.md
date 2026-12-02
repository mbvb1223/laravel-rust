# Lesson 4: Connect the app to Postgres, run migrate ✅

**Docs:** [configuration.md — Environment configuration](../../../docs/configuration.md#environment-configuration), [migrations.md — Running migrations](../../../docs/migrations.md#running-migrations)
**Commit:** none. `app/.env` is in `.gitignore`.

## Goal
- The app in the container can reach Postgres, and `laravel migrate` creates the default tables.

## What we did
| File | Change |
|---|---|
| `app/.env` | `DATABASE_URL` points at the `postgres` host |

```ini
DATABASE_URL=postgres://postgres:postgres@postgres/laravel
```

## Key points
- **`127.0.0.1` inside a container is that container itself**, not your machine and not Postgres. On the compose network every service gets a hostname equal to its service name, so Postgres is `postgres`.
- **Edit `.env` or put it in compose?** Process environment variables take precedence over `.env` ([configuration.md](../../../docs/configuration.md#environment-configuration)). Both work:

  | Option | Pros | Cons |
  |---|---|---|
  | `environment:` in compose | committed, works for anyone who clones the repo | configuration lives in two places |
  | edit `app/.env` (chosen) | all configuration in one place | `.env` isn't committed, others must edit it themselves |

- The first migrate creates 9 tables: `users`, `sessions`, `cache`, `jobs`, … Sessions and queues use the DB by default.
- The `postgres:postgres` password comes from `POSTGRES_PASSWORD` in [lesson 1](01-docker-postgres.md).

## Handy commands
```bash
docker compose exec app laravel migrate
docker compose exec app laravel migrate:status
docker compose exec postgres psql -U postgres -d laravel -c '\dt'
```
