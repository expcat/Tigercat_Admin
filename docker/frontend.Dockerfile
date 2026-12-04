# syntax=docker/dockerfile:1

FROM node:20-alpine AS build
ARG FRONTEND
WORKDIR /src
RUN --mount=type=bind,source=package.json,target=/src/package.json \
    corepack enable && corepack install --global "$(node -p "require('./package.json').packageManager")"

COPY pnpm-lock.yaml pnpm-workspace.yaml ./
COPY Tigercat.Admin.MockApi/package.json Tigercat.Admin.MockApi/
COPY Tigercat.Admin.${FRONTEND}/package.json Tigercat.Admin.${FRONTEND}/
RUN pnpm install --frozen-lockfile

COPY package.json ./
COPY Tigercat.Admin.MockApi/ Tigercat.Admin.MockApi/
COPY Tigercat.Admin.${FRONTEND}/ Tigercat.Admin.${FRONTEND}/
COPY scripts/ scripts/
RUN pnpm "build:$(echo "$FRONTEND" | tr '[:upper:]' '[:lower:]')"

FROM nginx:1.27-alpine AS runtime
ARG FRONTEND
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/Tigercat.Admin.${FRONTEND}/dist /usr/share/nginx/html

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1/healthz || exit 1
