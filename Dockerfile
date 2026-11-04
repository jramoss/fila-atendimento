# Monorepo: backend (API, tempo real, banco) e frontend (páginas estáticas servidas pelo backend).
# Build em duas etapas: compila o TypeScript do backend e depois copia só o necessário para a imagem final.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci
COPY backend backend
RUN npm run build -w backend

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --omit=dev -w backend && npm cache clean --force
# backend/dist tem o JS; backend/src/db/migrations é lido em tempo de execução pelo runner de migrações
COPY --from=build /app/backend/dist backend/dist
COPY backend/src/db/migrations backend/src/db/migrations
# o backend serve estas páginas (caminho relativo: backend/dist/src/http -> frontend/public)
COPY frontend/public frontend/public
USER node
WORKDIR /app/backend
EXPOSE 3001
CMD ["node", "dist/src/server.js"]
