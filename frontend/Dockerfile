FROM node:22-bookworm-slim
WORKDIR /service
ENV NEXT_TELEMETRY_DISABLED=1 BACKEND_URL=http://api:8000
RUN npm install -g pnpm@10.28.2
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build
USER node
CMD ["node","node_modules/next/dist/bin/next","start","--hostname","0.0.0.0"]
