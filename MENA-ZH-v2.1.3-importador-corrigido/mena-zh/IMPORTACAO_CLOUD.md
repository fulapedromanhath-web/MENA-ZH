# MENA ZH — Importação totalmente online

## O que o utilizador final precisa

Apenas navegador e Internet. Não precisa de instalar Docker, MariaDB, MySQL, Python ou Node.js.

## Arquitectura

1. O navegador envia o ZIP/SQL para o bucket privado `mena-private-backups` do Supabase.
2. A função Edge `start-legacy-import` valida a sessão Supabase Auth e exige `profiles.role = admin` e `profiles.active = true`.
3. A função cria um trabalho em `legacy_import_jobs`, gera uma URL assinada temporária e chama o worker cloud.
4. O worker descarrega o backup, extrai o maior ficheiro `.sql` do ZIP, restaura-o numa instância MariaDB efémera e executa o importador existente.
5. As linhas são enviadas em lotes para `legacy_import_rows`. O lote de staging original continua a ser a fonte de dados brutos.
6. A interface recebe a confirmação de aceitação; o estado detalhado fica em `legacy_import_jobs`.

## 1. Aplicar migração

No Supabase SQL Editor, depois das migrações 001–006, executar:

`supabase/migrations/007_cloud_backup_import.sql`

Esta migração cria o bucket privado e a tabela de trabalhos. Não torna o bucket público.

## 2. Publicar o worker cloud

O worker incluído em `cloud-import-worker/` foi preparado para um serviço persistente Railway com build Dockerfile. O Docker é utilizado apenas pela infraestrutura cloud para construir o ambiente isolado; não é instalado nem executado no computador do utilizador.

- Criar um repositório privado e publicar o conteúdo deste projecto.
- Criar um serviço Railway ligado ao repositório.
- Definir o Root Directory como `/` (raiz do repositório).
- Definir o Dockerfile path como `cloud-import-worker/Dockerfile`.
- Expor a porta HTTP indicada pela variável `PORT` (padrão 8080).
- Configurar as variáveis secretas:
  - `SUPABASE_URL` = URL do projecto Supabase.
  - `SUPABASE_SERVICE_ROLE_KEY` = chave service_role do projecto.
  - `MENA_WORKER_SHARED_SECRET` = segredo aleatório forte, igual ao configurado na função Edge.
- Não colocar estas chaves em `VITE_*`, no frontend, no GitHub ou no ZIP partilhado.
- Após o deploy, confirmar `https://TEU-WORKER/health` e guardar a URL base do serviço.

O worker necessita de um serviço persistente com armazenamento temporário suficiente para descarregar e restaurar os backups. Dimensionar disco e memória para pelo menos 2 GB de dump SQL descompactado, mais espaço temporário. A capacidade e os limites dependem do plano escolhido no fornecedor cloud.

## 3. Configurar a função Edge

Publicar `supabase/functions/start-legacy-import/index.ts` como função `start-legacy-import`.

Definir os segredos da função:
- `MENA_IMPORT_WORKER_URL` = URL base HTTPS do worker.
- `MENA_WORKER_SHARED_SECRET` = exactamente o mesmo segredo definido no worker.

As variáveis Supabase padrão (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) são disponibilizadas/configuradas no ambiente Edge conforme a configuração do projecto.

## 4. Configurar o frontend

Na Vercel:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

A área de importação exige uma sessão real do Supabase Auth e um registo activo em `public.profiles` com `role='admin'`. A versão demonstrativa com login local não cria esta sessão. Antes de operação real, concluir a integração de autenticação do MENA ZH e provisionar o administrador.

## 5. Operação

- Seleccionar Loja Grande (LG) ou Loja Pequena (LP).
- Seleccionar o ficheiro `.zip` ou `.sql`.
- Carregar em “Enviar e iniciar importação online”.
- Consultar `public.legacy_import_jobs` e `public.legacy_import_batches` para acompanhar o estado.

Estados do trabalho cloud: `uploaded`, `queued`, `downloading`, `restoring`, `staging`, `staged`, `failed`.

O worker actual processa um trabalho de cada vez. Backups enviados enquanto outro está em execução aguardam no worker; manter o serviço activo até os trabalhos terminarem. Se o worker for reiniciado a meio de um trabalho, verificar o estado em `legacy_import_jobs` e reiniciar a importação conforme necessário. A tabela de trabalhos é auditoria/orquestração, não substitui `legacy_import_batches`.

## 6. Limites e validação obrigatória

- Limite configurado no bucket: 2 GB por ficheiro.
- O worker procura um ficheiro `.sql` dentro do ZIP e escolhe o maior.
- O serviço necessita de espaço temporário e recursos suficientes para o dump descompactado e a base MariaDB restaurada.
- A importação é snapshot, não sincronização contínua com o software de facturação.
- `staged` não significa contabilizado. O sistema ainda precisa de classificar códigos de documentos, estados, movimentos e lojas, e reconciliar valores com os relatórios oficiais.
- Não publicar totais históricos até concluir essa reconciliação.
- A interface de gestão existente ainda contém áreas demonstrativas/localStorage. Esta alteração implementa o caminho de importação cloud, mas não transforma automaticamente todos os módulos operacionais em multiutilizador Supabase.

## Segurança

- Bucket privado e URL assinada de curta duração.
- Função Edge valida o utilizador e o perfil administrador.
- A service role permanece no worker cloud e na função Edge, nunca no navegador.
- Backups contêm informação comercial e possivelmente dados pessoais; usar repositório privado, acesso restrito e política de retenção.
