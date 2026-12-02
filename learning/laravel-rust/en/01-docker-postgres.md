# Lesson 1: Postgres with Docker Compose ✅

**Docs:** [installation.md — Databases and migrations](../../../docs/installation.md#databases-and-migrations)
**Commit:** `3fa2fff` (Setup Docker)

## Goal
- A Postgres database running with `docker compose up -d`, no app yet.

## What we did
| File | Change |
|---|---|
| `docker-compose.yml` | `postgres` service (image `postgres:18-alpine`), `postgres` volume |

```yaml
services:
  postgres:
    image: postgres:18-alpine
    environment:
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: laravel
    ports:
      - "5432:5432"
    volumes:
      - postgres:/var/lib/postgresql

volumes:
  postgres:
```

## Key points
- **The database is the only required service.** Sessions and queues are stored in the DB by default, and the cache lives in memory by default, so Redis is optional.
- **Postgres 18 moved its data directory:** mount the volume at `/var/lib/postgresql`, not `/var/lib/postgresql/data` as many older tutorials do.
- `POSTGRES_DB: laravel` creates the `laravel` database on the first run. The default user is `postgres`.
- The `postgres` volume keeps the data when the container is removed. Only `docker compose down -v` deletes it.
- The chosen learning approach: small steps, each step adds exactly one thing.

## Handy commands
```bash
docker compose up -d
docker compose ps                                        # postgres: Up
docker compose exec postgres psql -U postgres -c '\l'    # shows the "laravel" database
docker compose exec postgres psql -U postgres -d laravel # open psql
```
