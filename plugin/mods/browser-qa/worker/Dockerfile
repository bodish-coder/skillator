FROM node:22-bookworm-slim
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /opt/browser-qa
COPY runtime/package.json runtime/package-lock.json ./runtime/
RUN npm ci --omit=dev --prefix runtime \
    && ./runtime/node_modules/.bin/playwright install --with-deps --only-shell chromium \
    && rm -rf /var/lib/apt/lists/* \
    && npm cache clean --force
COPY runtime/index.mjs runtime/sandbox.mjs runtime/aria-refs.mjs ./runtime/
COPY worker/job.mjs worker/index.mjs ./worker/
USER node
ENTRYPOINT ["node", "/opt/browser-qa/worker/index.mjs"]
