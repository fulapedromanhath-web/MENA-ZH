# MENA ZH — caminhos e matriz de permissões (Modern Tech)

## Caminhos funcionais existentes
A aplicação desta entrega usa navegação interna por módulos (não rotas URL independentes). Os caminhos funcionais são os rótulos de navegação abaixo; podem ser convertidos em URLs dedicadas quando o router for introduzido.

| Caminho lógico | Módulo | URL sugerida futura |
|---|---|---|
| `Visão geral` | Dashboard | `/dashboard` |
| `Vendas` | Vendas/POS | `/vendas` |
| `Produtos` | Catálogo | `/produtos` |
| `Stock` | Inventário | `/stock` |
| `Compras` | Compras/entradas | `/compras` |
| `Perdas` | Perdas e quebras de stock | `/perdas` |
| `Funcionários` | Equipa | `/funcionarios` |
| `Créditos de funcionários` | Créditos em produtos e dinheiro | `/creditos-funcionarios` |
| `Folha salarial` | Payroll | `/folha-salarial` |
| `Despesas` | Despesas | `/despesas` |
| `Caixa` | Caixa | `/caixa` |
| `Transferências` | Entre lojas | `/transferencias` |
| `Relatórios` | Relatórios | `/relatorios` |
| `Importar backups` | Staging/importação MariaDB | `/importar-backups` |
| `Auditoria` | Registo de actividade | `/auditoria` |
| `Definições` | Configuração | `/definicoes` |

## Matriz de permissões
Legenda: **G** gerir/criar/editar; **L** leitura; **—** sem acesso. O âmbito de loja aplica-se mesmo quando a página está acessível.

| Módulo | Admin | Gerente | Caixa | Vendedor | Stock | Financeiro |
|---|---:|---:|---:|---:|---:|---:|
| Dashboard | G | L | L | L | L | L |
| Vendas | G | G | G | G | — | — |
| Produtos | G | G | L | L | G | — |
| Stock | G | G | L | — | G | — |
| Compras | G | G | — | — | G | — |
| Perdas | G | G | — | — | G | — |
| Funcionários | G | G | — | — | — | — |
| Créditos funcionários | G | G | — | — | — | G |
| Folha salarial | G | — | — | — | — | G |
| Importar backups | G | — | — | — | — | — |
| Despesas | G | G | — | — | — | G |
| Caixa | G | G | G | — | — | G |
| Transferências | G | G | — | — | G | — |
| Relatórios | G | G | — | — | G | G |
| Auditoria | G | L | — | — | — | L |
| Definições | G | — | — | — | — | — |

## Âmbito por utilizador
- **Administrador:** acesso transversal à empresa e às duas lojas; gere utilizadores, perfis, lojas e definições.
- **Gerente:** acesso operacional à loja atribuída; pode consultar e gerir operações da sua loja. Transferências entre lojas devem exigir aprovação/recepção conforme o fluxo a implementar.
- **Operador de caixa:** vendas e operações de caixa apenas na loja atribuída.
- **Vendedor:** registar vendas e consultar catálogo; sem acesso a custos, despesas, caixa ou relatórios financeiros.
- **Responsável de stock:** produtos, inventário, compras e transferências; limitado à loja atribuída.
- **Financeiro:** consulta financeira transversal, despesas, caixa, créditos, relatórios e auditoria; sem alteração de inventário ou registo de vendas.

## Regras obrigatórias
1. Negar por defeito: qualquer módulo/ação não listado é proibido.
2. O menu filtrado e a protecção de página no React são apenas UX; a autorização real tem de ser repetida no PostgreSQL via RLS e RPC.
3. Não permitir `INSERT/UPDATE/DELETE` directos do browser em vendas, pagamentos, stock, caixa, créditos ou transferências. Implementar RPCs transaccionais que verifiquem `auth.uid()`, função, loja, estado e saldo.
4. `admin` tem `store_id = NULL`; `finance` e os restantes cargos não administradores têm uma loja atribuída nesta versão.
5. Gerente, caixa, vendedor e stockkeeper nunca podem escolher `store_id` arbitrário no cliente. O servidor deve validar a loja associada ao perfil.
6. A migração `002_role_permissions.sql` cria funções auxiliares de autorização; as políticas RLS das tabelas e as RPCs de escrita ainda precisam de ser ligadas a estas funções e testadas antes da produção.
7. A aplicação continua em modo demonstração local até autenticação Supabase e sincronização estarem activas. A matriz não transforma `localStorage` em segurança real.

## Cores oficiais do projecto
O logótipo fornecido usa **verde e laranja**. A interface Modern Tech passa a usar verde como cor estrutural e laranja como acento/realce. Valores CSS principais: `#28743D`, `#174D2B`, `#F28C18`, `#D96B0B`.

## Autenticação e relatórios por período
A interface desta versão apresenta os perfis activos por nome e fotografia. O utilizador escolhe o seu perfil e autentica-se com a palavra-passe individual criada inicialmente pelo administrador. O primeiro arranque exige a criação da conta de administrador. No cadastro de funcionário são definidos função, loja, fotografia e palavra-passe inicial.

Os relatórios incluem filtros Diário, Semanal (semana iniciada à segunda-feira) e Mensal. O administrador consulta Loja Grande, Loja Pequena ou Todas as lojas. Gerentes, vendedores, caixa, responsável de stock e financeiro ficam vinculados à loja atribuída; apenas o administrador tem âmbito global. O perfil Financeiro não recebe acesso global por defeito.

**Nota técnica:** o login implementado no ZIP é uma demonstração local, não autenticação multiutilizador de produção. Para produção, criar utilizadores no Supabase Auth pelo backend seguro, associar `auth.users` a `profiles`, armazenar fotos no Storage e aplicar RLS/RPCs. A palavra-passe nunca deve ser guardada em texto simples nem criada directamente no cliente em produção.
