FROM node:22-alpine

WORKDIR /app

RUN adduser -D fermo && chown fermo:fermo /app

COPY --chown=fermo:fermo package.json package-lock.json ./

USER fermo

RUN npm ci

COPY --chown=fermo:fermo . .

ARG FORCELOCALINSTANCE

RUN npm run build

RUN npm prune --omit=dev

EXPOSE 8080

CMD ["npm", "run", "preview"]
