# MENA ZH v2.1.2 — Correcção de autenticação

Esta versão substitui o registo/login local guardado em localStorage/sessionStorage por autenticação real do Supabase Auth.

## Comportamento
- Não apresenta o formulário de criação de administrador em cada navegador.
- Apresenta entrada por e-mail e palavra-passe para a conta já criada em Supabase → Authentication → Users.
- Restaura a sessão persistida pelo Supabase no mesmo navegador.
- Em navegador ou dispositivo diferente, solicita apenas início de sessão com a mesma conta; não cria outra conta.
- Depois do login, consulta `public.profiles` e exige perfil activo para obter nome, função e loja.
- A importação continua a validar `role = admin` e `active = true`.

## Requisitos
Na Vercel, configurar `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (Project URL e anon/public key). Nunca usar a service_role no frontend.

A conta deve existir em Supabase Auth e ter uma linha correspondente em `public.profiles`, com `user_id` igual ao UUID de `auth.users`, `role = admin` e `active = true`. O administrador deve ter `store_id = NULL`.

Esta alteração corrige o fluxo de autenticação do frontend; não cria automaticamente o perfil administrativo nem valida o deploy na conta Vercel do utilizador.
