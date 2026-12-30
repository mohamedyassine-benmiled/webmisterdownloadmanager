# Fork-owned Web image. Keep upstream's root Dockerfile available unchanged.
# Build with: docker build -f docker/web.Dockerfile -t webmisterdownloadmanager .
ARG PROFILE=release
# Both base images pinned by digest, the same as upstream's root Dockerfile (move them together).
FROM rust:1-trixie@sha256:223cc32ddca8f3ee90c436dbc94b6b5f052ea7f9653c5201e9612f08ad7d21b8 AS build
ARG PROFILE
RUN apt-get update \
 && apt-get install -y --no-install-recommends cmake libclang-dev \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY . .
ENV CARGO_PROFILE_RELEASE_DEBUG=false
RUN set -e; \
    cargo build --locked --profile "$PROFILE" -p mdm-app -p mdm-cli; \
    out="target/$PROFILE"; if [ "$PROFILE" = dev ]; then out=target/debug; fi; \
    mkdir -p /out; cp "$out/misterdownloadmanager" "$out/misterdownloadmanager-cli" /out/; \
    strip /out/*; \
    rm -rf target /usr/local/cargo/registry /usr/local/cargo/git

FROM debian:trixie-slim@sha256:a72b4433de1cf7d6bae0c4cee74d0547f58601a643b3375f070c51600d63b6b2
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /config /downloads && chown 1000:1000 /config /downloads
COPY --from=build /out/ /usr/local/bin/
ENV MDM_DATA_DIR=/config MDM_DOWNLOADS=/downloads
VOLUME ["/config", "/downloads"]
EXPOSE 8463
USER 1000:1000
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
    CMD ["misterdownloadmanager-cli", "health"]
# Flags supplied after the image name are passed to the existing app, not a second server.
ENTRYPOINT ["misterdownloadmanager", "--web"]
