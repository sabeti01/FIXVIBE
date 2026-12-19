FROM mcr.microsoft.com/playwright:v1.66.1-noble
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && mkdir -p /evidence && chown pwuser:pwuser /evidence
COPY audit.mjs server.mjs ./
USER pwuser
EXPOSE 8080
CMD ["node","server.mjs"]
