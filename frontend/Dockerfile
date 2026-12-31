# syntax=docker/dockerfile:1
FROM node:26-trixie AS builder
WORKDIR /app
# Pin the CLI to the same Native Shell release as the mobile module and CI.
RUN case "$(uname -m)" in \
      x86_64) arch=x86_64; sha=51bfac1ad4a0cda659142aa786fb90de2f141ef26c8c93571348c13a9a693cb0 ;; \
      aarch64) arch=arm64; sha=f944b07238214d1e625d49dde7a15652d838f759e44524fbe62a3a9ba0d3cbf3 ;; \
      *) exit 1 ;; \
    esac && \
    curl -fsSL --retry 3 "https://github.com/longbridge/nsh/releases/download/v0.12.0/nsh-linux-$arch.tar.gz" -o /tmp/nsh.tar.gz && \
    echo "$sha  /tmp/nsh.tar.gz" | sha256sum -c - && tar -xzf /tmp/nsh.tar.gz -C /opt
ENV NSH_HOME=/opt/nsh PATH=/opt/nsh/bin:$PATH
RUN nsh component add web
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY native native
COPY scripts scripts
COPY public public
RUN npm run build

FROM nginx:1.27-alpine AS runtime
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY docker-entrypoint.sh /docker-entrypoint.d/40-lab-inventory-config.sh
RUN chmod +x /docker-entrypoint.d/40-lab-inventory-config.sh
ENV API_BASE_URL=/api/v1
ENV API_UPSTREAM=http://backend:8000
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget --quiet --tries=1 --spider http://127.0.0.1/ || exit 1
