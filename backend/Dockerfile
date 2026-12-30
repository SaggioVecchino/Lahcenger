FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DB_PATH=/data/app.db \
    UPLOAD_FOLDER=/data/uploads \
    PORT=5000

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

RUN useradd --create-home --uid 10001 appuser \
    && mkdir -p /data \
    && chown -R appuser:appuser /data /app
USER appuser

VOLUME ["/data"]
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request, sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:5000/health', timeout=3).status == 200 else 1)"

# A single worker: Socket.IO rooms and the in-process rate limiter live in
# memory. Concurrency comes from threads (threading async mode + simple-websocket).
CMD ["gunicorn", "--workers", "1", "--threads", "32", "--bind", "0.0.0.0:5000", "--access-logfile", "-", "app:app"]
