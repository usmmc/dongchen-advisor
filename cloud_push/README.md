# Dongchen push and releases

Use one worker per data directory: live subscribers and the last 20 events are in memory. From the repository root, with Python 3.11+ in a virtual environment:

```sh
pip install 'fastapi>=0.115,<0.130' 'uvicorn>=0.34,<1' 'python-multipart>=0.0.18,<1'
export CLOUD_ADMIN_TOKEN="$(openssl rand -hex 32)"
export CLOUD_CLIENT_TOKEN="$(openssl rand -hex 32)"
python -m cloud_push.server
```

Keep tokens in a private environment file for persistent deployments. The admin bearer token enables `/api/admin/*`; without it publishing is disabled. The optional client bearer token gates both SSE and updates. Configure the same value as `CLOUD_PUSH_TOKEN` locally. `PORT` defaults to 8000. `CLOUD_DATA_DIR` defaults to `./cloud_push/data` (Docker: `/data`); retain the volume and rotate `events.jsonl`, which contains message text.

Docker with the exported tokens:

```sh
docker build -t dongchen-push cloud_push
docker run -d --restart unless-stopped -p 127.0.0.1:8000:8000 -v dongchen-data:/data -e CLOUD_ADMIN_TOKEN -e CLOUD_CLIENT_TOKEN -e PUBLIC_BASE_URL=https://push.example.com dongchen-push
```

Set `PUBLIC_BASE_URL` to your external HTTPS origin (otherwise the request base is used). Firewall the backend port. Example nginx location inside a TLS server:

```nginx
location / {
    proxy_pass http://127.0.0.1:8000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_read_timeout 90s;
    client_max_body_size 512m;
}
```

Verify `/health`, then use `/docs` for request schemas. Send `Authorization: Bearer <admin token>` on publish requests. Publish all platforms for each version; previous platform entries persist until replaced.
