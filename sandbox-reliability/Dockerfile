FROM node:26-bookworm-slim AS build
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY sandbox-reliability/package.json sandbox-reliability/package-lock.json ./
RUN npm ci --ignore-scripts
COPY sandbox-reliability/ ./
RUN npm run build

FROM node:26-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/dist ./dist
USER node
EXPOSE 4000
CMD ["node", "dist/service/main.js"]
