# Development image: runs the CRA dev server (`npm start`) with hot reload.
# docker-compose.yml mounts ./frontend/src and ./frontend/public into it so
# edits on the host reload the page inside the container.
FROM node:22-slim AS dev

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

# Listen on all interfaces for Docker port mapping, do not try to open a
# browser inside the container, and poll for file changes so bind mounts work
# reliably on Windows/macOS.
ENV HOST=0.0.0.0 \
    PORT=3000 \
    BROWSER=none \
    WATCHPACK_POLLING=true \
    CHOKIDAR_USEPOLLING=true

EXPOSE 3000

CMD ["npm", "start"]

# Production build: compile the static bundle once (used by `production`).
FROM dev AS build

ARG REACT_APP_BACKEND_URI=http://localhost:5000
ARG REACT_APP_SEARCH_DEBOUNCE_MS=1000
ENV REACT_APP_BACKEND_URI=$REACT_APP_BACKEND_URI \
    REACT_APP_SEARCH_DEBOUNCE_MS=$REACT_APP_SEARCH_DEBOUNCE_MS

RUN npm run build

# Production runtime: serve the compiled static files with nginx.
FROM nginx:1.27-alpine AS production

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/build /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
