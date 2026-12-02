FROM node:24-trixie-slim AS node

FROM rust:1-trixie

RUN rustup component add clippy rustfmt

COPY --from=node /usr/local/bin/node /usr/local/bin/
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

RUN curl -fsSL https://laravel.com/install.sh \
    | LARAVEL_CLI_UNMANAGED_INSTALL=/usr/local/bin sh

WORKDIR /workspace
