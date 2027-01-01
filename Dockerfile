# Node app plus the Java runtime and ViaProxy.jar that VIAPROXY mode needs (26.2+ and 1.7.x and older).
FROM node:24-bookworm-slim AS build
WORKDIR /app
# better-sqlite3 may compile from source
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
ENV JAVA_HOME=/opt/java/openjdk
ENV PATH="$JAVA_HOME/bin:$PATH"
COPY --from=eclipse-temurin:25-jre-noble $JAVA_HOME $JAVA_HOME
WORKDIR /app
ADD --checksum=sha256:d2e5a69bea90e3b5d9e1c8be182070f9af22b008d1ba2ddae998bd3961be660c https://github.com/ViaVersion/ViaProxy/releases/download/v3.5.1/ViaProxy-3.5.1.jar data/viaproxy/ViaProxy.jar
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY --from=build /app/config config
COPY package.json ./
CMD ["node", "dist/server/index.js"]
