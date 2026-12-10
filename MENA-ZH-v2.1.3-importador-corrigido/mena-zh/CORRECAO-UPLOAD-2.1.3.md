# MENA ZH v2.1.3 — correcção do envio de backups

## Sintoma corrigido
A interface ficava apenas com a mensagem “A carregar backup para armazenamento privado...” sem mostrar progresso. O código anterior usava o método de upload simples do Supabase Storage e não apresentava o progresso real.

## Alterações
- Upload resumível via TUS (`tus-js-client`) para ficheiros grandes.
- Envio em blocos de 6 MiB, com tentativas automáticas em caso de falha de rede.
- Indicador de progresso persistente com percentagem e MB enviados.
- Botão bloqueado durante o envio para evitar iniciar uploads duplicados.
- Depois do upload, a aplicação chama a função `start-legacy-import`.
- Se o serviço cloud ainda não estiver configurado, a interface apresenta o erro devolvido pela função em vez de ficar silenciosa.

## Publicação
1. Substituir a versão anterior pelo conteúdo desta pasta.
2. Na Vercel, confirmar Root Directory `mena-zh`, Build Command `npm run build`, Output Directory `dist`.
3. Fazer novo deploy para instalar `tus-js-client`.
4. Testar primeiro com um ficheiro pequeno de teste. Depois enviar o backup real e acompanhar a percentagem.

## Nota operacional
Esta versão melhora o envio e a visibilidade do progresso. Não publica automaticamente o worker cloud Railway nem configura os segredos da função Edge. Após o upload, a função `start-legacy-import` ainda precisa de estar publicada e configurada com `MENA_IMPORT_WORKER_URL` e `MENA_WORKER_SHARED_SECRET`; o worker precisa de estar online e com as variáveis Supabase. Se esses serviços não estiverem configurados, o ficheiro poderá chegar ao bucket, mas o processamento não será iniciado.
