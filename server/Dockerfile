# Backend Dockerfile (Cloud Run)
FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --production
COPY . .
ENV NODE_ENV=production
# Cloud Run sets the PORT env var (usually 8080). Our app reads process.env.PORT.
EXPOSE 8080
CMD ["node", "index.js"]
