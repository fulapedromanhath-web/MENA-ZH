[README.md](https://github.com/user-attachments/files/36173856/README.md)
# MENA ZH — Gestão Empresarial de Duas Lojas

Aplicação web React/Vite para a administração central da **Loja Grande** e da **Loja Pequena**, com moeda AOA (Kwanza). Preparada para alojamento na Vercel e integração com Supabase.

## Estado honesto desta entrega

Esta é uma versão de reconstrução funcional em **modo local de demonstração** acrescida de esquema Supabase, rotinas server-side e processador cloud de importação MariaDB para staging. O frontend ainda guarda as operações de demonstração no `localStorage`; o login local não é autenticação segura multiutilizador. **Não usar para contabilidade oficial, payroll real ou operação multi-dispositivo antes de concluir a ligação Supabase, testar as RPCs/RLS e reconciliar os backups.**

## Módulos presentes na interface

- Dashboard e navegação por loja / visão consolidada;
- produtos, stock, vendas, compras, perdas/quebras, despesas, caixa e transferências;
- funcionários com salário-base;
- créditos de funcionários em produtos e em dinheiro;
- cálculo demonstrativo de folha mensal, com desconto automático dos créditos em aberto e proteção contra duplicação local por funcionário/período;
- relatórios diários, semanais, mensais e anuais, com gráfico comparativo de vendas, compras, despesas, payroll e perdas;
- área de recepção/verificação inicial de ficheiros de backup;
- exportação CSV, auditoria local e cópia JSON.

O processamento demonstrativo de payroll não é ainda uma ordem de pagamento nem substitui a revisão de legislação laboral, impostos, Segurança Social, limites de descontos, faltas, subsídios ou aprovação da administração. A versão Supabase fornece tabelas e uma RPC transacional de cálculo/alocação de créditos, mas exige provisionamento, integração do cliente e testes de aceitação antes da produção.

## Backups das lojas

Os dois ZIPs recebidos foram analisados estruturalmente. Ambos indicam MariaDB 10.11.7 e MySqlBackup.NET 2.3.8.0, com 312 tabelas cada, mas existem diferenças de tabelas e colunas. Consulte `ANALISE_BACKUPS.md`.

A área web **não carrega** dumps de 126–202 MB no browser. O pacote inclui `docker-compose.importer.yml` e `tools/import_mariadb_to_supabase.py`, que carregam cada dump numa MariaDB local isolada e enviam os registos para staging privado no Supabase em lotes. Consulte `IMPORTADOR_BACKUPS.md`.

**Staging não é contabilização.** Nenhuma linha importada entra automaticamente nos totais financeiros. É obrigatório mapear os códigos de tipo/estado dos documentos, movimentos, lojas e armazéns, e reconciliar os resultados com relatórios oficiais antes de publicar relatórios financeiros históricos.

## Instalação frontend

Requisitos: Node.js 20+ e npm 10+.

```bash
npm install
npm run dev
npm run build
npm run preview
```

## Vercel

- Framework: Vite
- Build command: `npm run build`
- Output directory: `dist`
- Root directory: `mena-zh` se publicar a partir do ZIP extraído mantendo a pasta superior.
- Variáveis públicas do cliente: `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
- **Nunca** criar variável `VITE_SUPABASE_SERVICE_ROLE_KEY`. A service role é segredo administrativo e só pode existir num ambiente privado de importação/backend.

## Supabase

Aplicar por ordem no SQL Editor:

1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_role_permissions.sql`
3. `supabase/migrations/003_profile_access_and_reports.sql`
4. `supabase/migrations/004_payroll_and_employee_cash_credits.sql`
5. `supabase/migrations/005_legacy_import_staging.sql`
6. `supabase/migrations/006_stock_losses.sql`\n7. `supabase/migrations/007_cloud_backup_import.sql`

As migrações criam as tabelas-base, payroll, créditos monetários, alocação de descontos e staging de backups. Ainda é necessário criar utilizadores no Supabase Auth, associar os seus UUIDs a `profiles`, concluir operações transacionais para vendas/stock/compras/despesas/transferências, e ligar o frontend a essas operações. Não se deve usar `localStorage` como fonte de verdade em produção.

## Dados confidenciais

Os backups SQL reais não são incluídos no pacote. `imports/` e `.env.importer` estão no `.gitignore`. Não enviar dumps, dados de clientes/funcionários nem a service role para GitHub público.


## Nota de compatibilidade SQL (v2.0.1)

A migração `001_initial_schema.sql` cria os tipos ENUM dentro de blocos `DO` que ignoram apenas o erro `duplicate_object`. Tipos existentes não são apagados nem recriados. Se um tipo existente tiver valores diferentes dos esperados, inspecione os valores antes de avançar; não elimine o tipo em produção.


## Importação 100% online (v2.1.0)\n\nA importação online exige configurar uma vez o processador cloud e a função Edge conforme `IMPORTACAO_CLOUD.md`. O ZIP não contém chaves, tokens nem credenciais. A interface de importação exige uma sessão Supabase Auth e perfil `admin` activo; o modo de demonstração/local não autentica utilizadores.\n
