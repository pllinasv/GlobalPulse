FROM node:22-bookworm-slim
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ENV BACKEND_URL=http://backend:8000
RUN pnpm build
EXPOSE 3000
CMD ["pnpm", "start"]
