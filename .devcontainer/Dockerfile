FROM mcr.microsoft.com/devcontainers/typescript-node:5-26-trixie

RUN curl -fsSL https://packages.redis.io/redis-cli/install.sh | REDIS_CLI_VERSION=8.12.2 sh

RUN npx playwright install-deps

USER node

# Create mountpoints for caches
RUN mkdir -p ~/.vscode-server/extensions
RUN mkdir -p ~/.cache
