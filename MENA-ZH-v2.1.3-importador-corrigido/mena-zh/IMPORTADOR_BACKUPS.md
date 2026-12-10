# Importação de backups — redireccionado para cloud

A importação suportada nesta versão é online. Não execute o importador Python localmente e não instale Docker/MariaDB/Python no computador do utilizador.

Siga `IMPORTACAO_CLOUD.md` para configurar o worker cloud, a função Edge e as variáveis secretas. O ficheiro `tools/import_mariadb_to_supabase.py` é executado internamente pelo worker cloud, não pelo utilizador.

`STAGED` significa que os dados de origem foram preservados em staging. Não significa que os documentos foram classificados nem contabilizados. Antes de publicar relatórios históricos, é obrigatório mapear tipos/estados de documentos e reconciliar totais com o programa original.
