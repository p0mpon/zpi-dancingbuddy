# Deployment (AWS Learner Lab, EC2 + S3)

How the production server is set up and updated. Go through every checkbox in order;
each step says who does it and how to check it worked.

| What | Value |
|---|---|
| Server | EC2, Ubuntu, t3.medium (2 vCPU, 4 GiB RAM + 4 GB swap, 24 GiB disk) |
| Address | http://52.21.246.178 (Elastic IP; plain http for now, see [HTTPS later](#https-later)) |
| Files | S3 bucket `onbeat-dance-app-zpi-2026` (private), region `us-east-1` |
| S3 access | the server's IAM role (LabInstanceProfile / LabRole), no AWS keys anywhere |
| Stack | `docker-compose.prod.yml`, secrets in `.env.prod` (never committed) |

```
Browser ──http:80──► nginx (frontend container) ──/api/, /admin/──► Django (uvicorn)
   │                                                                  │      │
   │                                                         Postgres ◄┘      └► Redis ► Celery workers
   │                                                                                     │
   └──────── videos, thumbnails, admin CSS (15-minute signed links) ◄──── S3 bucket ◄───┘
```

Only port 80 is open. Django, Postgres and Redis are reachable only inside Docker.

---

## 1. AWS setup (whoever manages the Learner Lab account, once)

- [ ] **Server running** with the Elastic IP `52.21.246.178` attached.
- [ ] **IAM role attached**: EC2 → Instances → the server → Security tab → IAM Role shows `LabRole`.
- [ ] **Bucket exists**: `onbeat-dance-app-zpi-2026` in `us-east-1`, "Block all public access" on,
      "Object Ownership: ACLs disabled". No bucket policy is needed: the app only uses signed links.
- [ ] **Metadata hop limit = 2**: EC2 → Instances → the server → Actions → Instance settings →
      *Modify instance metadata options* → **Metadata response hop limit: 2** → Save.
      Takes effect immediately.
      *Why:* the app runs in Docker containers, one network "hop" further than the server.
      With the default limit of 1 the containers can't get LabRole's credentials, and every
      upload fails with `Unable to locate credentials`.
- [ ] **Security group inbound rules**:
  - HTTP, port 80, source `0.0.0.0/0` (the website)
  - SSH, port 22, source: preferably only your own IP
  - nothing else (no 8000, no 5432)
- [ ] **SSH key** shared with whoever deploys: Learner Lab → AWS Details → Download PEM (`labsuser.pem`).

## 2. Before deploying (developer, on the laptop)

- [ ] All changes are merged into the branch that gets deployed (normally `main`) and pushed.
- [ ] Tests pass locally (see `backend/README.md`).
- [ ] If the change adds a new environment variable: it's added to `.env.prod.example` **and**
      to `.env.prod` on the server (step 3.3), or the backend won't start.

## 3. First deploy (on the server)

All commands from here on run **on the server** over SSH, not on the laptop.

### 3.1 Connect

```bash
chmod 400 labsuser.pem               # only on Linux/macOS; ssh refuses keys others can read
ssh -i labsuser.pem ubuntu@52.21.246.178
```

- [ ] Docker Compose v2 is installed: `docker compose version` prints `v2.x`.
      (The old `docker-compose` with a hyphen is not enough.)
- [ ] If `docker` commands say *permission denied*: run them with `sudo`, or once
      `sudo usermod -aG docker ubuntu`, then log out and back in.

### 3.2 Get the code

The repository is private, so the server needs read access. Easiest: a GitHub fine-grained
personal access token with read-only access to this repository (*Contents: Read*); use it as
the password when `git clone` asks.

```bash
git clone https://github.com/p0mpon/zpi-dancingbuddy.git dancingbuddy
cd dancingbuddy
git checkout main
```

- [ ] `ls` shows `docker-compose.prod.yml` and `.env.prod.example`.

### 3.3 Create `.env.prod`

```bash
cp .env.prod.example .env.prod
python3 -c "import secrets; print(secrets.token_urlsafe(50))"    # copy the output
nano .env.prod
```

Replace both `change-me` values (save: Ctrl+O, Enter; exit: Ctrl+X):

- [ ] `DJANGO_SECRET_KEY` = the generated key
- [ ] `POSTGRES_PASSWORD` = a strong password. Keep it somewhere safe; it's set in the
      database on its **first** start, and changing it in this file later does not change it there.

Leave the rest as in the template. Check especially:

- [ ] `USE_S3=true`, `AWS_STORAGE_BUCKET_NAME=onbeat-dance-app-zpi-2026`, `AWS_S3_REGION_NAME=us-east-1`
- [ ] **No** `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` or `AWS_S3_ENDPOINT_URL` lines
- [ ] `DJANGO_SECURE_SSL_REDIRECT=false` and `DJANGO_SECURE_COOKIES=false` (plain http;
      with `true` login doesn't work)
- [ ] `chmod 600 .env.prod` (only the owner can read the secrets)

### 3.4 Build and start

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

The first build takes several minutes (Python packages, React build). Then:

```bash
docker compose -f docker-compose.prod.yml ps
```

- [ ] Six services are `Up`: `db` and `redis` (healthy), `dancing-buddy-backend`, `celery-worker`,
      `celery-grading-worker`, `dancing-buddy-frontend`.
- [ ] Only the frontend shows a published port (`0.0.0.0:80->80/tcp`).

On every start the backend first runs `migrate` (database changes) and `collectstatic`
(uploads the admin CSS/JS to `static/` in the bucket), then starts uvicorn. If it keeps
restarting, read its log (see [Troubleshooting](#troubleshooting)).

### 3.5 Check S3 access from inside the containers

```bash
docker compose -f docker-compose.prod.yml exec dancing-buddy-backend \
  python -c "import boto3; boto3.client('s3').head_bucket(Bucket='onbeat-dance-app-zpi-2026'); print('S3 OK')"
```

- [ ] Prints `S3 OK`.
  - `Unable to locate credentials` → the hop limit is still 1 (step 1).
  - `403 Forbidden` → LabRole has no access to the bucket, or the bucket name is wrong.
  - `404 Not Found` → the bucket doesn't exist (name or region).

### 3.6 Create the admin account

```bash
docker compose -f docker-compose.prod.yml exec dancing-buddy-backend python manage.py createsuperuser
```

### 3.7 Check the app in a browser

- [ ] http://52.21.246.178 shows the app; reloading a page like `/library` still works.
- [ ] Register a user, log out, log in again: you stay logged in after a reload.
- [ ] Upload a short video. After a moment it gets a thumbnail and its analysis finishes.
- [ ] The video plays, and jumping around in it works.
- [ ] http://52.21.246.178/admin/ looks styled (CSS loads from S3), and you can log in with the admin account.
- [ ] AWS Console → S3 → the bucket: the video is under `media/videos/`, its thumbnail under
      `media/thumbnails/`, and the admin files under `static/`.
- [ ] Known limitation on plain http: the **camera doesn't start** (browsers only allow it on
      HTTPS), so recording a dance attempt doesn't work until [HTTPS](#https-later) is set up.

### 3.8 Check that it survives a restart

```bash
sudo reboot
```

Wait a minute, connect again, then:

- [ ] `docker compose -f docker-compose.prod.yml ps` shows all six services `Up` again.
- [ ] The website works and the uploaded video is still there.

---

## 4. Later deploys (updating the code)

```bash
ssh -i labsuser.pem ubuntu@52.21.246.178
cd dancingbuddy
git pull
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
```

- [ ] New environment variables (compare `.env.prod.example` with `.env.prod`) are added to `.env.prod` **before** `up`.
- [ ] All six services `Up`; the website works.
- [ ] Optional: free the disk from old images: `docker image prune -f`.

Database migrations and static files are applied automatically on start. Deploy when nobody
is uploading: a video that a worker is processing at that moment is interrupted, and its
analysis has to be started again from the app.

## 5. Learner Lab sessions

- When a lab session ends, the EC2 server stops; when the next session starts, it boots and
  all containers start by themselves (`restart: unless-stopped`). Nothing to do.
- Data survives: the database is in the Docker volume `dancingbuddy-prod_postgres_data`,
  the files are in S3. The Elastic IP stays the same.
- Signed video links last 15 minutes; a page left open longer needs a reload to play again.

## 6. Backups

There are no automatic backups. S3 files survive the server, the **database does not**:
if the server or its disk is deleted, all users, videos' data and scores are gone.

Make a backup (on the server), then copy it to your laptop:

```bash
docker compose -f docker-compose.prod.yml exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > backup-$(date +%F).dump
```

```bash
scp -i labsuser.pem ubuntu@52.21.246.178:dancingbuddy/backup-*.dump .
```

Restore into a running stack (replaces what's in the database):

```bash
docker compose -f docker-compose.prod.yml exec -T db \
  sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < backup-YYYY-MM-DD.dump
```

## 7. Never do this

- **`docker compose -f docker-compose.prod.yml down -v`**: `-v` deletes the database volume
  with all data. Plain `down` (without `-v`) is safe.
- **Commit `.env.prod`** or paste its contents into chats or tickets.
- **Put AWS keys into `.env.prod`**: the server's role gives access; Learner Lab keys expire after 4 hours anyway.
- **Set `default_acl` / `AWS_DEFAULT_ACL` to `public-read`**: the bucket has ACLs disabled and every upload would fail.
- **Open ports 8000, 5432 or 6379** in the security group or in the compose file.
- **Run the dev stack (`docker-compose.yml`) on the server**: it uses Django's dev server and opens the database port.

## Troubleshooting

All logs:   `docker compose -f docker-compose.prod.yml logs --tail 100`
One service, live:   `docker compose -f docker-compose.prod.yml logs -f dancing-buddy-backend`
(other services: `celery-worker`, `celery-grading-worker`, `dancing-buddy-frontend`, `db`)

| Symptom | Likely cause | Fix |
|---|---|---|
| Site doesn't load at all | Port 80 not open in the security group, or the frontend container is down | Step 1; `ps` |
| `502 Bad Gateway` on `/api/` | Backend is starting or crashing | Backend log; wait for `migrate`/`collectstatic` to finish |
| Backend restarts in a loop, `Set the ... environment variable` | A variable missing in `.env.prod` | Add it, `up -d` again |
| Backend log: `Unable to locate credentials` | Hop limit is 1 | Step 1 |
| `400 Bad Request` on every page | The address you opened isn't in `DJANGO_ALLOWED_HOSTS` | Add it to `.env.prod` |
| Login seems to work but you're logged out after a reload; `403 CSRF` on forms | `DJANGO_SECURE_COOKIES=true` on plain http | Set `false` (until HTTPS) |
| Upload fails with `413` | Video over 500 MB | Expected limit |
| Video stays "pending" forever | A Celery worker is down or crashing | `celery-worker` log |
| Video plays, then stops after a while with an error | The 15-minute link expired | Reload the page |
| Admin page without styling | `collectstatic` failed (S3 access) | Backend log, step 3.5 |
| Disk full | Old Docker images / build cache | `docker image prune -f`, `docker builder prune -f` |

---

## HTTPS later

Needed for the camera (dance recording). Not set up yet; when there's a domain:

1. Point the domain (or a free subdomain, e.g. DuckDNS) at `52.21.246.178`.
2. Get a Let's Encrypt certificate on the server (e.g. `certbot certonly --standalone` while the stack is stopped).
3. Add a `listen 443 ssl` server block with the certificate to `frontend/nginx.prod.conf` and a
   redirect from port 80 to 443; in `docker-compose.prod.yml` publish `443:443` and mount the
   certificate folder into the frontend container.
4. Security group: allow HTTPS, port 443.
5. `.env.prod`: `DJANGO_ALLOWED_HOSTS=<domain>`, `DJANGO_CSRF_TRUSTED_ORIGINS=https://<domain>`,
   `DJANGO_SECURE_SSL_REDIRECT=true`, `DJANGO_SECURE_COOKIES=true`, `DJANGO_SECURE_HSTS_SECONDS=3600`.
6. `docker compose -f docker-compose.prod.yml up -d --build`.

No Django code changes are needed, and the frontend works unchanged (it calls `/api/` on whatever address it was opened from).
