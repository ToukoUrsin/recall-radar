FROM node:22-alpine AS build
WORKDIR /app
COPY app/package.json app/package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY app/ ./
RUN npm run build

FROM node:22-alpine
WORKDIR /srv
COPY server/ ./server/
COPY --from=build /app/dist ./app/dist
ENV PORT=8080 NODE_ENV=production
EXPOSE 8080
CMD ["node", "server/server.mjs"]
