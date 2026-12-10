# Análise estrutural dos dois backups recebidos

A análise foi feita sobre o conteúdo SQL dos dois ZIPs, sem copiar os dados de clientes, fornecedores, funcionários ou documentos para este pacote.

| Atributo | Loja Grande | Loja Pequena |
|---|---:|---:|
| Dump | `xd.sql` | `xd.sql` |
| Gerador | MySqlBackup.NET 2.3.8.0 | MySqlBackup.NET 2.3.8.0 |
| Servidor indicado | MariaDB 10.11.7 | MariaDB 10.11.7 |
| Data/hora indicada | 02/12/2026 18:32:46 | 02/12/2026 15:41:03 |
| Tabelas `CREATE TABLE` | 312 | 312 |
| Tamanho SQL descompactado | aprox. 201,8 MB | aprox. 126,5 MB |

## Diferenças estruturais observadas

Os dois dumps têm 308 nomes de tabelas em comum. Quatro tabelas aparecem apenas num dos lados:

- Apenas Loja Grande: `fiscalevents`, `voucherexternalservicebarcodes`.
- Apenas Loja Pequena: `documentsbodyshistory`, `documentsheadershistory`.

Além disso, 15 tabelas com o mesmo nome têm diferenças de colunas/definições. Entre as diferenças identificadas estão `IsSelfBilling` em tabelas de documentos, campos de entidades, `PresentationOrder` em `itemsgroups`, `PhoneNumber` em `reservations` e campos de configuração fiscal/pagamentos.

Por isso, o importador lê cada tabela a partir do catálogo real do MariaDB e não assume um esquema rígido partilhado. O staging preserva os dados e a origem antes de qualquer normalização.

## Tabelas candidatas para mapeamento financeiro

- `documentsheaders`: data, tipo de documento, número, loja, subtotal, descontos, impostos, total, montantes pagos e estado de eliminação.
- `documentsbodys`: artigos, quantidades, preço, descontos, totais, tipo de documento e armazéns de origem/destino.
- `businessaccountledger`: movimentos de contas correntes, montantes, tipos e referências de documentos.
- `fixedexpensesandrevenues`: despesas/receitas fixas ou recorrentes, montantes e periodicidade.
- `items` e `itemstock`: catálogo e quantidades por armazém.
- `employeechecking`: registos de assiduidade.
- `cashieraccountsession`: sessões de caixa e operador.

Estes nomes e campos são pistas de estrutura, não uma classificação contabilística suficiente. Antes de calcular receitas, custos, lucros, perdas ou transferências, é necessário mapear os valores de `DocumentTypeId`, `BalanceType`, `MovementType`, estados de anulação e chaves de loja/armazém, e reconciliar os resultados com relatórios oficiais do programa.
