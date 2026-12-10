#!/usr/bin/env python3
"""Stage a full MariaDB snapshot into private Supabase JSONB tables.

This tool intentionally preserves raw source rows. It does NOT classify financial
transactions or publish them into the accounting ledger.
"""
from __future__ import annotations
import argparse, hashlib, json, os, sys, time
from datetime import date, datetime, time as dtime
from decimal import Decimal
from pathlib import Path

from dotenv import load_dotenv
load_dotenv(".env.importer")
import pymysql
from pymysql.cursors import DictCursor
from supabase import create_client


def json_value(value):
    if isinstance(value, (datetime, date, dtime)):
        return value.isoformat(sep=" ") if isinstance(value, datetime) else value.isoformat()
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, bytes):
        return value.hex()
    return value


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), default=json_value)


def sha256_file(path: Path) -> str:
    h=hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda:f.read(4*1024*1024), b""):
            h.update(chunk)
    return h.hexdigest()


def parse_dump_metadata(path: Path):
    with path.open("rb") as f: head=f.read(4096).decode("utf-8","replace")
    import re
    dump=re.search(r"Dump Time:\s*([^\r\n]+)",head)
    server=re.search(r"Server version\s+([^\r\n]+)",head)
    return dump.group(1).strip() if dump else None, server.group(1).strip() if server else None


def main():
    ap=argparse.ArgumentParser(description="Importa snapshots MariaDB para staging privado do Supabase")
    ap.add_argument("--store-code",required=True,choices=["LG","LP"],help="LG=Loja Grande; LP=Loja Pequena")
    ap.add_argument("--file",required=True,type=Path,help="Ficheiro xd.sql original já descompactado")
    ap.add_argument("--batch-size",type=int,default=150)
    args=ap.parse_args()
    if not args.file.is_file(): ap.error("O ficheiro SQL indicado não existe")
    if not 1 <= args.batch_size <= 500: ap.error("batch-size deve estar entre 1 e 500")

    url=os.getenv("SUPABASE_URL"); key=os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        print("Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente local. Nunca use a service role no frontend.",file=sys.stderr); return 2
    db={"host":os.getenv("MARIADB_HOST","127.0.0.1"),"port":int(os.getenv("MARIADB_PORT","3307")),
        "user":os.getenv("MARIADB_USER","mena_import"),"password":os.getenv("MARIADB_PASSWORD","local_import_only"),
        "database":os.getenv("MARIADB_DATABASE","legacy"),"charset":"utf8mb4","cursorclass":DictCursor,
        "connect_timeout":20,"read_timeout":180,"write_timeout":180}
    supa=create_client(url,key)
    store_code=args.store_code
    store_resp=supa.table("stores").select("id,company_id,code,name").eq("code",store_code).limit(1).execute()
    if not store_resp.data:
        print(f"Loja {store_code} não encontrada. Execute as migrações 001 a 005 primeiro.",file=sys.stderr); return 2
    store=store_resp.data[0]
    file_hash=sha256_file(args.file); dump_time,server_version=parse_dump_metadata(args.file)
    existing=supa.table("legacy_import_batches").select("id,status").eq("store_id",store["id"]).eq("source_sha256",file_hash).eq("status","staged").limit(1).execute()
    if existing.data:
        print("Este ficheiro já foi integralmente colocado em staging para esta loja. Nada foi repetido.")
        return 0
    batch=supa.table("legacy_import_batches").insert({"company_id":store["company_id"],"store_id":store["id"],
        "source_file_name":args.file.name,"source_sha256":file_hash,"source_dump_time":dump_time,
        "source_server_version":server_version,"status":"loading","started_at":datetime.utcnow().isoformat()+"Z"}).execute().data[0]
    batch_id=batch["id"]; total=0; table_count=0
    try:
        conn=pymysql.connect(**db)
        with conn.cursor() as cur:
            cur.execute("SHOW TABLES")
            table_names=[list(r.values())[0] for r in cur.fetchall()]
        for table_name in table_names:
            # Table names originate from SHOW TABLES; quote defensively.
            quoted="`"+table_name.replace("`","``")+"`"
            with conn.cursor() as cur:
                cur.execute(f"SHOW KEYS FROM {quoted} WHERE Key_name='PRIMARY'")
                pk_rows=cur.fetchall()
                pk_cols=[r["Column_name"] for r in sorted(pk_rows,key=lambda x:x["Seq_in_index"])]
                cur.execute(f"SELECT * FROM {quoted}")
                columns=[d[0] for d in cur.description]
                while True:
                    rows=cur.fetchmany(args.batch_size)
                    if not rows: break
                    payload=[]
                    for row in rows:
                        normalized={k:json_value(v) for k,v in row.items()}
                        row_json=canonical(normalized)
                        row_hash=hashlib.sha256(row_json.encode("utf-8")).hexdigest()
                        key_data={k:normalized.get(k) for k in pk_cols} if pk_cols else normalized
                        source_key=hashlib.sha256(canonical(key_data).encode("utf-8")).hexdigest()
                        payload.append({"company_id":store["company_id"],"store_id":store["id"],"import_batch_id":batch_id,"last_seen_batch_id":batch_id,
                            "source_table":table_name,"source_key":source_key,"row_sha256":row_hash,"row_data":normalized})
                    # Stable row hashes make repeated full snapshots idempotent while preserving changed versions.
                    supa.rpc("stage_legacy_import_rows", {"p_rows": payload}).execute()
                    total+=len(payload)
            table_count+=1
            print(f"[{table_count}/{len(table_names)}] {table_name} · {total:,} linhas processadas",flush=True)
        conn.close()
        supa.rpc("finalize_legacy_import_batch", {"p_batch_id": batch_id}).execute()
        supa.table("legacy_import_batches").update({"status":"staged","tables_seen":table_count,"rows_seen":total,
            "rows_staged":total,"completed_at":datetime.utcnow().isoformat()+"Z"}).eq("id",batch_id).execute()
        print(f"Concluído: {table_count} tabelas, {total:,} linhas lidas. Lote {batch_id}")
        print("Estado: STAGED. Ainda requer mapeamento e reconciliação antes de entrar nos relatórios financeiros.")
        return 0
    except Exception as exc:
        supa.table("legacy_import_batches").update({"status":"failed","tables_seen":table_count,"rows_seen":total,
            "error_summary":str(exc)[:1500],"completed_at":datetime.utcnow().isoformat()+"Z"}).eq("id",batch_id).execute()
        raise

if __name__=="__main__":
    raise SystemExit(main())
