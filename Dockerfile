FROM node:22-slim
WORKDIR /game
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY index.html style.css ./
COPY assets assets
COPY src src
COPY server server
COPY tools tools
ENV DATA_DIR=/data PORT=8080
VOLUME /data
EXPOSE 8080
CMD ["node", "server/run.js"]
