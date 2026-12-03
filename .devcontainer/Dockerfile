# Pinned to the image major version so base-image breaking changes are opt-in.
FROM mcr.microsoft.com/devcontainers/javascript-node:4-22-trixie

USER root

# Tooling used by the Makefile (and by GNOME Shell extension development in general):
#   gnome-shell      -> `gnome-extensions` CLI (pack/install/enable)
#   gjs              -> `gjs` interpreter
#   libglib2.0-bin   -> `glib-compile-schemas`, `gsettings`
#   gettext          -> `xgettext`, `msgfmt`, `msgmerge`
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        gnome-shell \
        gjs \
        libglib2.0-bin \
        gettext \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# Harden the image: the base image grants the `node` user passwordless sudo.
# Development here only needs unprivileged tooling, so remove the escalation
# path. Extra system packages belong in this Dockerfile, not in a running
# container.
RUN rm -f /etc/sudoers.d/node

USER node
