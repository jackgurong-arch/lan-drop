# Stage 1: Build server and client
FROM node:22-alpine AS builder

WORKDIR /app

# Install root (server) dependencies
COPY package*.json tsconfig.json ./
RUN npm install

# Install client dependencies
COPY client/package*.json ./client/
RUN npm --prefix client install

# Copy source files and build both server and client
COPY server ./server
COPY client ./client
RUN npm run build:server && npm --prefix client run build

# Stage 2: Production runtime
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# Install production-only root dependencies
COPY package*.json ./
RUN npm install --omit=dev

# Copy compiled server and built client static assets
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/client/dist ./client/dist

EXPOSE 3000

CMD ["npm", "start"]
