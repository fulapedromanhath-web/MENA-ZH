FROM python:3.11-slim

ENV DEBIAN_FRONTEND=noninteractive PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends mariadb-server mariadb-client ca-certificates unzip && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY cloud-import-worker/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY cloud-import-worker/app.py .
COPY tools/import_mariadb_to_supabase.py /app/import_mariadb_to_supabase.py
RUN mkdir -p /run/mysqld /var/lib/mysql /tmp/mena-jobs && chown -R mysql:mysql /run/mysqld /var/lib/mysql
EXPOSE 8080
CMD ["python", "app.py"]
