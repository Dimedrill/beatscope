FROM node:22-bookworm-slim AS node
FROM python:3.12-slim-bookworm
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY server.py apify_audio.py .
COPY docs docs
ENV HOST=0.0.0.0 PORT=8080
USER 10001
CMD ["python", "server.py"]
