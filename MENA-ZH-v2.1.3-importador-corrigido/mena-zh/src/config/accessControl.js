// Central authorization map. The same role keys are defined in Supabase app_role.
// Paths are the existing navigation labels used by App.jsx.
export const ROLE_LABELS = { admin:'Administrador', manager:'Gerente de vendas', cashier:'Caixa', seller:'Vendedor', stockkeeper:'Responsável de stock', finance:'Financeiro' }
export const ROLE_ACCESS = {
  admin: { pages:['*'], actions:['*'], storeScope:'all' },
  manager: { pages:['Visão geral','Vendas','Produtos','Stock','Compras','Perdas','Funcionários','Créditos de funcionários','Despesas','Caixa','Transferências','Relatórios','Auditoria'], actions:['sale','product','stock','purchase','loss','credit','expense','cash','transfer'], storeScope:'assigned' },
  cashier: { pages:['Visão geral','Vendas','Caixa'], actions:['sale','cash'], storeScope:'assigned' },
  seller: { pages:['Visão geral','Vendas','Produtos'], actions:['sale'], storeScope:'assigned' },
  stockkeeper: { pages:['Visão geral','Produtos','Stock','Compras','Perdas','Transferências','Relatórios'], actions:['product','stock','purchase','loss','transfer'], storeScope:'assigned' },
  finance: { pages:['Visão geral','Créditos de funcionários','Folha salarial','Despesas','Caixa','Relatórios','Auditoria'], actions:['credit','expense','cash'], storeScope:'assigned' },
}
export const canAccessPage = (role, page) => !!ROLE_ACCESS[role] && (ROLE_ACCESS[role].pages.includes('*') || ROLE_ACCESS[role].pages.includes(page))
export const canPerform = (role, action) => !!ROLE_ACCESS[role] && (ROLE_ACCESS[role].actions.includes('*') || ROLE_ACCESS[role].actions.includes(action))
export const canViewAllStores = role => ROLE_ACCESS[role]?.storeScope === 'all'
