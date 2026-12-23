
FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG FORCELOCALINSTANCE
ARG SHA
ARG RM_SOVRAHI
ARG THEME_STORE_URL=https://fermo-theme.sbar.fyi
ARG VITE_OPENREPLAY_PROJECT_KEY
ARG VITE_OPENREPLAY_INGEST_POINT
ARG VITE_OPENREPLAY_SAMPLE_RATE

RUN npm run build && npm prune --omit=dev


FROM node:22-alpine

RUN apk upgrade --no-cache \
	&& adduser -D fermo

WORKDIR /app

COPY --from=build --chown=fermo:fermo /app /app

RUN rm -rf /usr/local/lib/node_modules/npm \
	/usr/local/bin/npm \
	/usr/local/bin/npx

USER fermo

EXPOSE 8080

CMD ["node", "server.js"]
