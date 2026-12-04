# Stage 1: build frontend (≈ `npm run build` in a PHP project)
FROM node:24-trixie-slim AS assets
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# Stage 2: compile the Rust binary (no equivalent in PHP)
FROM rust:1-trixie AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock build.rs ./
COPY .cargo .cargo
# Compile only the dependencies against stub sources, so this layer stays cached until Cargo.lock changes.
RUN mkdir src && echo 'fn main() {}' > src/main.rs && touch src/lib.rs \
    && cargo build --release --locked
COPY src src
COPY database database
# COPY keeps the files' original mtimes, which can be older than the stub build; touch so Cargo rebuilds the app.
RUN touch src/main.rs src/lib.rs && cargo build --release --locked

# Stage 3: runtime — no Rust, no Node, no PHP-FPM, no Nginx
FROM debian:trixie-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/target/release/app ./app
COPY --from=assets /app/public ./public
COPY resources/views ./resources/views
RUN mkdir -p storage/app storage/logs

ENV APP_ENV=production \
    SERVER_HOST=0.0.0.0 \
    SERVER_PORT=10000
EXPOSE 10000

# Render free plan has no pre-deploy command, so migrate on boot.
CMD ["sh", "-c", "./app migrate --force && exec ./app"]
