FROM node:26-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app/realtime-prototype
COPY realtime-prototype/package.json realtime-prototype/package-lock.json ./
RUN npm ci --omit=dev
COPY realtime-prototype/server.js ./server.js
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "const s=require('node:net').connect(8080,'127.0.0.1');s.on('connect',()=>{s.end();process.exit(0)});s.on('error',()=>process.exit(1))"
CMD ["node", "server.js"]
