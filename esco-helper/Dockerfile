ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-alpine

ENV NODE_ENV=production \
    PORT=8080 \
    IP=0.0.0.0 \
    ESCO_FILES_PREFIX=esco_labels_expanded

WORKDIR /usr/src/app

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY constants/ ./constants
COPY controllers/ ./controllers
COPY lib/ ./lib
COPY routes/ ./routes
COPY utils/ ./utils
COPY index.js ./

USER node

EXPOSE 8080

# The server only starts listening once the ESCO tables are downloaded and loaded,
# so the first successful response means the service is ready.
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
    CMD wget -qO /dev/null "http://${IP}:${PORT}/api/v1/swagger/" || exit 1

CMD ["node", "index.js"]
