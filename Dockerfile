# Dockerfile — the backend (FastAPI + the reading models), for any container host:
# an Oracle Cloud Always Free VM (see docker-compose.yml), Google Cloud Run,
# Render or Hugging Face Spaces.
# Python 3.14: the version the pinned packages in backend/requirements.txt were tested with
FROM python:3.14-slim

# Install system C libraries required by OpenCV and PyTorch
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    libgomp1 \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy requirements and install dependencies.
# OpenSSL 3.5 opens TLS with a large post-quantum greeting, and on some cloud
# networks (seen on Azure) the package index never answers it: pip then times
# out with "No matching distribution found". For this one step, pip offers the
# classic key exchanges instead. The server's own connections are not changed.
COPY backend/requirements.txt .
RUN printf '%s\n' 'openssl_conf = openssl_init' '[openssl_init]' 'ssl_conf = ssl_sect' \
        '[ssl_sect]' 'system_default = system_default_sect' \
        '[system_default_sect]' 'Groups = X25519:P-256:X448:P-384:P-521' > /tmp/classic-tls.cnf \
    && OPENSSL_CONF=/tmp/classic-tls.cnf pip install --no-cache-dir --default-timeout=60 --retries 8 -r requirements.txt \
    && rm /tmp/classic-tls.cnf

# Copy backend application source code and models
COPY backend/ ./backend/
COPY models/ ./models/
COPY app.py ./

# Run as an ordinary user, not root. The database lives in /app/backend/data:
# mount a volume there (or set DATABASE_PATH) so accounts survive a redeploy.
RUN useradd --create-home --uid 10001 app \
    && mkdir -p /app/backend/data "/app/CLEANED DATA SET" \
    && chown -R app:app /app/backend "/app/CLEANED DATA SET"
USER app

# The correction memory and the drawn boxes are kept on the data volume too
# (they start from the copies bundled in backend/ the first time).
ENV PYTHONPATH=/app \
    PYTHONUNBUFFERED=1 \
    APP_ENV=production \
    YOLO_AUTOINSTALL=false \
    FORWARDED_ALLOW_IPS=* \
    CORRECTIONS_MEMORY_PATH=/app/backend/data/corrections_memory.json \
    USER_BOXES_PATH=/app/backend/data/user_boxes.json \
    YOLO_CONFIG_DIR=/app/backend/data/.ultralytics \
    MPLCONFIGDIR=/tmp/matplotlib

EXPOSE 7860 8000 10000

HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
    CMD curl -fsS "http://127.0.0.1:${PORT:-7860}/health" || exit 1

# --proxy-headers: the visitor's own address comes from the host's proxy
# (X-Forwarded-For), so sign-in limits apply per visitor, not to everyone at once.
# FORWARDED_ALLOW_IPS=* is right when the container is reachable only through
# that proxy (Cloud Run, Render, Spaces, or docker-compose with Caddy in front).
CMD uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-7860} \
    --proxy-headers --forwarded-allow-ips "${FORWARDED_ALLOW_IPS}" \
    --timeout-keep-alive 30
