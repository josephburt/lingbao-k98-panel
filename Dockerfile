# syntax=docker/dockerfile:1
#
# Stage 1 mirrors the vendor's WebHID hub (hub.lingbaoes.com) at build time so
# no third-party code is vendored in this repo, then patches it to be
# English-first with auto-reconnect and wraps it with our theme + guide.
FROM python:3.12-alpine AS build
WORKDIR /src
COPY scripts/ scripts/
COPY site/ site/
RUN python3 scripts/build_site.py

FROM nginx:1.27-alpine
COPY --from=build /src/site/ /usr/share/nginx/html/
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
