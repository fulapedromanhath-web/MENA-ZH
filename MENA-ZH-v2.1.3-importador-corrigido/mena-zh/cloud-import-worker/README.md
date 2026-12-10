# MENA ZH — Trabalhador de importação na nuvem

## Dependências

O `requirements.txt` instala FastAPI, Uvicorn, Requests, PyMySQL, python-dotenv e Supabase Python SDK. O Dockerfile instala MariaDB temporário para restaurar o dump antes de o enviar para as tabelas privadas de staging.

## Variáveis privadas no serviço de nuvem

Configurar no Railway (ou serviço equivalente), nunca no React/Vite:

- `SUPABASE_URL`: URL do projecto Supabase.
- `SUPABASE_SERVICE_ROLE_KEY`: chave service role do projecto. Manter apenas como variável secreta no serviço.
- `MENA_WORKER_SHARED_SECRET`: segredo longo e aleatório, igual ao configurado nas variáveis da Edge Function.
- `PORT`: fornecida automaticamente pelo Railway; se não for, usar `8080`.

Na Edge Function `start-legacy-import`, configurar também `MENA_IMPORT_WORKER_URL` (URL pública HTTPS deste serviço) e `MENA_WORKER_SHARED_SECRET` com o mesmo segredo.

## Publicação

1. Publicar a pasta `cloud-import-worker` e o script `tools/import_mariadb_to_supabase.py` no mesmo repositório.
2. No Railway, usar o `railway.toml` e o Dockerfile `cloud-import-worker/Dockerfile`, com contexto de build na raiz do repositório.
3. Adicionar as três variáveis secretas do trabalhador indicadas acima.
4. Publicar/reiniciar o serviço e confirmar `https://<dominio-do-worker>/health`.
5. Confirmar que a Edge Function tem `MENA_IMPORT_WORKER_URL` e o mesmo `MENA_WORKER_SHARED_SECRET`.
6. Só depois iniciar a importação da Loja Grande (LG). Validar o lote em staging antes de iniciar a Loja Pequena (LP).

## Segurança e limites

- A chave `SUPABASE_SERVICE_ROLE_KEY` nunca deve ser colocada no frontend, GitHub ou em mensagens.
- O bucket `mena-private-backups` deve continuar privado.
- O trabalhador aceita apenas URLs HTTPS do mesmo domínio Supabase configurado.
- O download e o dump SQL têm limite operacional de 2 GB.
- A importação actual grava linhas originais em `legacy_import_rows` (staging). Não publica automaticamente vendas, produtos, stock ou movimentos financeiros nas tabelas operacionais.
