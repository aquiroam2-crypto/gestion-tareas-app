# Frontend Dockerfile (Vite build + static serve)
FROM node:20-alpine AS build
# Permite inyectar la URL del API en tiempo de build
ARG VITE_API_URL
ENV VITE_API_URL=${VITE_API_URL}
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --production=false
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
# Dynamic nginx port using envsub at runtime
RUN apk add --no-cache bash
COPY <<'EOF' /start.sh
#!/bin/bash
set -e
PORT="${PORT:-8080}"
cat > /etc/nginx/conf.d/default.conf <<CONF
server {
  listen ${PORT};
  root /usr/share/nginx/html;
  location / { try_files $uri /index.html; }
}
CONF
exec nginx -g 'daemon off;'
EOF
RUN chmod +x /start.sh
EXPOSE 8080
CMD ["/start.sh"]
