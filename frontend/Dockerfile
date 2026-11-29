FROM node:24-bookworm-slim AS development
WORKDIR /app
COPY frontend/package*.json ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY frontend/ ./
CMD ["npm","run","dev","--","--host","0.0.0.0","--port","5173"]

FROM development AS browser-tests
RUN npx playwright install --with-deps chromium
CMD ["npm","run","test:e2e"]
