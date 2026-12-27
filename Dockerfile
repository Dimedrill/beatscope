FROM ghcr.io/imputnet/cobalt:11
USER root
RUN apk add --no-cache python3
WORKDIR /beatscope
COPY server.py cobalt_client.py ./
COPY docs docs
ENV HOST=0.0.0.0 PORT=8080 API_LISTEN_ADDRESS=127.0.0.1 API_PORT=9000 API_URL=http://127.0.0.1:9000/ DURATION_LIMIT=600 IMPORT_ENGINE=cobalt PYTHONDONTWRITEBYTECODE=1
USER node
CMD ["sh", "-c", "(cd /app && exec node src/cobalt.js) & exec python3 server.py"]
