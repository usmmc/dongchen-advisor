FROM python:3.12-slim
WORKDIR /srv
RUN pip install --no-cache-dir 'fastapi>=0.115,<0.130' 'uvicorn>=0.34,<1' 'python-multipart>=0.0.18,<1' && mkdir /data && chown 10001:10001 /data
COPY __init__.py server.py ./cloud_push/
ENV CLOUD_DATA_DIR=/data PORT=8000 PYTHONDONTWRITEBYTECODE=1
USER 10001:10001
EXPOSE 8000
CMD ["python", "-m", "cloud_push.server"]
