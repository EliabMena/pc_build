FROM rust:1.100.1-slim-trixie AS build

WORKDIR /app

COPY Cargo.toml Cargo.lock ./
COPY migrations ./migrations
# `sqlx::migrate!` calcula un SHA-384 sobre los bytes crudos. Un checkout
# Windows (CRLF) produciría un checksum distinto al de la base creada con LF
# y la API se negaría a arrancar. Normalizar antes de compilar conserva los
# checksums históricos.
RUN find migrations -type f -name '*.sql' -exec sed -i 's/\r$//' {} +
COPY src ./src

RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/app/target \
    cargo build --release --locked \
 && cp target/release/pc-builder-api /tmp/pc-builder-api

FROM debian:13.8-slim AS runtime

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --user-group api

COPY --from=build /tmp/pc-builder-api /usr/local/bin/pc-builder-api

USER api
EXPOSE 8080
ENTRYPOINT ["pc-builder-api"]
