FROM oven/bun:1.3.13 AS build
WORKDIR /app

COPY package.json bun.lock tsconfig.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN bun install --frozen-lockfile

COPY prisma prisma
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN bun run db:generate && bun run build:api

FROM oven/bun:1.3.13 AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY --from=build /app/package.json /app/bun.lock ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/prisma ./prisma
RUN mkdir -p /app/storage && chown -R bun:bun /app/storage

USER bun
EXPOSE 3001
CMD ["bun", "apps/api/dist/index.js"]
