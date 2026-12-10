import os, re, json, uuid, zipfile, shutil, hashlib, subprocess, threading, time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse
import requests
from http.server import BaseHTTPRequestHandler
from fastapi import FastAPI, Header, HTTPException, BackgroundTasks
from pydantic import BaseModel, Field

APP=FastAPI(title="MENA ZH Cloud Import Worker", version="1.0.0")
ROOT=Path("/tmp/mena-jobs")
ROOT.mkdir(parents=True,exist_ok=True)
LOCK=threading.Lock()
ACTIVE=False

class JobRequest(BaseModel):
    job_id: str
    store_code: str = Field(pattern="^(LG|LP)$")
    signed_url: str
    file_name: str
    supabase_url: str

def headers(token):
    return {"apikey": token, "Authorization": f"Bearer {token}", "Content-Type":"application/json"}

def update_job(base, token, job_id, payload):
    r=requests.patch(f"{base}/rest/v1/legacy_import_jobs?id=eq.{job_id}",headers={**headers(token),"Prefer":"return=minimal"},json=payload,timeout=30)
    r.raise_for_status()

def download_file(url, dest, max_bytes=2_000_000_000):
    # The upload bucket is capped at 2 GiB; enforce a second limit in the worker.
    written = 0
    with requests.get(url,stream=True,timeout=(30,180)) as r:
        r.raise_for_status()
        declared = r.headers.get("Content-Length")
        if declared and int(declared) > max_bytes:
            raise ValueError("O ficheiro excede o limite de 2 GB do importador.")
        with open(dest,"wb") as f:
            for chunk in r.iter_content(1024*1024):
                if not chunk:
                    continue
                written += len(chunk)
                if written > max_bytes:
                    raise ValueError("O ficheiro excede o limite de 2 GB do importador.")
                f.write(chunk)

def find_sql(path, work):
    if path.suffix.lower()==".sql": return path
    if path.suffix.lower()!=".zip": raise ValueError("Formato não suportado. Envie ZIP ou SQL.")
    with zipfile.ZipFile(path) as z:
        candidates=[i for i in z.infolist() if not i.is_dir() and i.filename.lower().endswith(".sql")]
        if not candidates: raise ValueError("O ZIP não contém um ficheiro .sql.")
        # Prefer the largest SQL dump, but reject oversized or suspicious archives.
        chosen=max(candidates,key=lambda x:x.file_size)
        if chosen.file_size > 2_000_000_000: raise ValueError("O dump SQL excede o limite operacional de 2 GB.")
        if chosen.file_size > max(path.stat().st_size, 1) * 200:
            raise ValueError("O ZIP tem uma taxa de compressão anormal; importação bloqueada por segurança.")
        target=work/"source.sql"
        copied=0
        with z.open(chosen) as src, open(target,"wb") as dst:
            while True:
                chunk=src.read(1024*1024)
                if not chunk: break
                copied += len(chunk)
                if copied > 2_000_000_000:
                    raise ValueError("O dump SQL excede o limite operacional de 2 GB.")
                dst.write(chunk)
        return target

def start_mariadb():
    subprocess.run(["service","mariadb","start"],check=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    # Wait until local socket responds.
    for _ in range(60):
        p=subprocess.run(["mariadb-admin","ping"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        if p.returncode==0: break
        time.sleep(1)
    else: raise RuntimeError("MariaDB temporário não iniciou.")
    subprocess.run(["mariadb","-e","DROP DATABASE IF EXISTS legacy; CREATE DATABASE legacy CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE USER IF NOT EXISTS 'mena_import'@'127.0.0.1' IDENTIFIED BY 'local_import_only'; GRANT ALL PRIVILEGES ON legacy.* TO 'mena_import'@'127.0.0.1'; FLUSH PRIVILEGES;"],check=True)

def run_import(req, base, token, worker_key):
    global ACTIVE
    LOCK.acquire()
    ACTIVE=True
    work=ROOT/str(uuid.UUID(req.job_id))
    work.mkdir(parents=True,exist_ok=True)
    try:
        update_job(base,token,req.job_id,{"status":"downloading","started_at":datetime.now(timezone.utc).isoformat()})
        archive=work/"upload.bin"
        download_file(req.signed_url,archive)
        sql=find_sql(archive,work)
        digest=hashlib.sha256()
        with open(sql,"rb") as f:
            for block in iter(lambda:f.read(4*1024*1024),b""): digest.update(block)
        update_job(base,token,req.job_id,{"status":"restoring","source_sha256":digest.hexdigest(),"source_file_name":req.file_name})
        start_mariadb()
        # Restore is streamed to the local ephemeral MariaDB instance in this cloud worker.
        with open(sql,"rb") as f:
            proc=subprocess.run(["mariadb","legacy"],stdin=f,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=7200)
        if proc.returncode: raise RuntimeError("Falha ao restaurar dump: "+proc.stdout[-2500:])
        update_job(base,token,req.job_id,{"status":"staging","progress_message":"Backup restaurado; a enviar linhas para staging privado."})
        env=os.environ.copy()
        env.update({"SUPABASE_URL":req.supabase_url,"SUPABASE_SERVICE_ROLE_KEY":token,
                    "MARIADB_HOST":"127.0.0.1","MARIADB_PORT":"3306","MARIADB_DATABASE":"legacy",
                    "MARIADB_USER":"mena_import","MARIADB_PASSWORD":"local_import_only"})
        result=subprocess.run(["python","/app/import_mariadb_to_supabase.py","--store-code",req.store_code,"--file",str(sql),"--batch-size","50"],env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=14400)
        if result.returncode: raise RuntimeError(result.stdout[-3500:])
        update_job(base,token,req.job_id,{"status":"staged","progress_message":result.stdout[-3500:],"completed_at":datetime.now(timezone.utc).isoformat()})
    except Exception as e:
        try: update_job(base,token,req.job_id,{"status":"failed","error_summary":str(e)[:3500],"completed_at":datetime.now(timezone.utc).isoformat()})
        except Exception: pass
    finally:
        shutil.rmtree(work,ignore_errors=True)
        ACTIVE=False
        LOCK.release()

@APP.get("/health")
def health():
    return {"ok":True,"service":"mena-zh-cloud-import-worker","active":ACTIVE}

@APP.post("/jobs")
def create_job(req: JobRequest, background: BackgroundTasks, x_mena_worker_key: str=Header(default="")):
    expected=os.getenv("MENA_WORKER_SHARED_SECRET","")
    if not expected or x_mena_worker_key!=expected: raise HTTPException(401,"Unauthorized")
    try:
        uuid.UUID(req.job_id)
    except ValueError:
        raise HTTPException(400,"Identificador de trabalho inválido")
    if not req.file_name or len(req.file_name) > 255:
        raise HTTPException(400,"Nome de ficheiro inválido")
    base=os.getenv("SUPABASE_URL","").rstrip("/")
    token=os.getenv("SUPABASE_SERVICE_ROLE_KEY","")
    if not base or not token: raise HTTPException(500,"Worker Supabase configuration missing")
    if req.supabase_url.rstrip("/")!=base: raise HTTPException(400,"Supabase project mismatch")
    # Signed URLs must belong to this Supabase project; reject arbitrary download hosts.
    try:
        if urlparse(req.signed_url).netloc.lower() != urlparse(base).netloc.lower() or urlparse(req.signed_url).scheme != "https":
            raise ValueError
    except Exception:
        raise HTTPException(400,"URL de backup inválido")
    # The service role remains only in this private worker, never in browser code.
    background.add_task(run_import,req,base,token,expected)
    return {"accepted":True,"job_id":req.job_id}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(APP, host="0.0.0.0", port=int(os.getenv("PORT", "8080")))
