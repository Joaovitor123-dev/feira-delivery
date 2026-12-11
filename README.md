# Feira Delivery

Aplicativo web responsivo e instalável (PWA) com vitrine pública para clientes e painel privado para lojistas. Cada conta administra sua própria loja, catálogo, configurações e pedidos.

## Executar localmente

```powershell
npm install
npm run dev
```

Para validar a versão de produção:

```powershell
npm run build
npm run preview
```

Em desenvolvimento, a vitrine pública fica em `http://localhost:5173/feira-da-familia`. Sem as variáveis do Supabase, a página inicial abre o painel em **modo de prévia**, sem proteção por login, para permitir a construção e avaliação do app. O botão **Ver minha loja** abre a vitrine em outra aba, sem um link para retornar ao painel.

Na área **Minha loja**, o responsável define o valor da entrega ou marca **Entrega grátis**. Na sacola, o cliente escolhe entre receber em casa ou retirar no local; a taxa e o total são atualizados antes de ir aos dados do pedido.

Pedidos de entrega avançam por **Recebido → Em preparo → Saiu para entrega → Concluído**; retiradas passam por **Recebido → Em preparo → Pronto para retirada → Concluído**. Na vitrine conectada ao Supabase, o cliente pode abrir **Meus pedidos** e informar o nome completo e o telefone usados na compra. A consulta mostra somente pedidos da loja que correspondem aos dois dados; se houver mais de um, todos são listados. O navegador mantém os dados de acesso para mostrar os pedidos acompanhados diretamente na vitrine; eles saem dessa lista quando o administrador marca o pedido como concluído. O cancelamento fica disponível somente enquanto o pedido está como **Recebido**; ao cancelar, apenas os itens daquele pedido voltam ao estoque. Pedidos cancelados não entram nos valores de vendas e produtos vendidos. Na página **Pedidos**, é possível excluir pedidos concluídos ou cancelados após confirmação; os pedidos e itens associados são removidos permanentemente. A visão geral considera apenas pedidos criados no dia, enquanto relatórios e produtos mais vendidos usam o histórico completo.

Em **Ofertas**, crie descontos de 1% a 90% para produtos disponíveis, edite o percentual, pause/ative ou remova a promoção. O preço promocional aparece na vitrine e na sacola, e o pedido registra o preço aplicado. Com o Supabase configurado, as ofertas são compartilhadas pela loja; sem ele, ficam neste dispositivo.

Em **Minha loja**, use **Configurar/Editar** no item de horário de funcionamento para salvar o texto exibido na vitrine pública. Em **Mais → Configurações**, cadastre a chave Pix da loja; ela aparece aos clientes quando escolhem Pix e pode ser copiada no checkout. O comprovante anexado aparece nos pedidos recentes da **Visão geral** e na página **Pedidos**; imagens e arquivos PDF são aceitos. Em **Mais → Financeiro**, confirme pagamentos de pedidos, acompanhe faturamento por período, lucro estimado, despesas, caixa e contas a pagar/receber. Informe custo unitário nos produtos e configure taxas de pagamento/custo de entrega para incluir essas estimativas no resultado. Despesas podem ser pagas ou pendentes, editadas e categorizadas livremente. O botão **Apagar fluxo de caixa** arquiva da visualização todas as movimentações; pedidos, despesas e o histórico auditável são preservados. Exporte o relatório em CSV compatível com Excel ou use a impressão do navegador para salvar em PDF.

No modo de prévia, os dados locais são separados por identificador da loja: a Feira da Família usa `feira-da-familia`; outras vitrines podem ser abertas por `/<identificador>` e seus painéis de prévia por `/painel/<identificador>`. Os dados antigos da Feira da Família são migrados para o espaço dela sem apagar as chaves originais.

## Configurar contas e lojas

1. Crie um projeto no Supabase e habilite o provedor **Email** em Authentication. Permita novos cadastros; a confirmação de e-mail pode permanecer ativada.
2. Configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` em `.env.local` para desenvolvimento e em `.env.pages-supabase.local` para o build público. Use a URL do projeto e a chave **publishable** (ou anon) do Supabase. Ambos os arquivos locais são ignorados pelo Git.
3. No SQL Editor, execute as migrations em ordem: `supabase/migrations/20261204112000_public_storefront.sql`, `supabase/migrations/20261204145500_admin_expenses.sql`, `supabase/migrations/20261205230000_multi_tenant_accounts.sql`, `supabase/migrations/20261208190000_public_order_access.sql`, `supabase/migrations/20261208204000_public_order_lookup_by_name.sql`, `supabase/migrations/20261208211000_rename_primary_store.sql`, `supabase/migrations/20261209100000_financial_management.sql`, `supabase/migrations/20261209102700_clear_manual_cashflow.sql`, `supabase/migrations/20261209110000_clear_all_cashflow_and_pdf_receipts.sql` e `supabase/migrations/20261210210000_subscription_billing_gate.sql`. A última migration exige as tabelas e funções das migrations anteriores; ela bloqueia o acesso aos dados do painel até a confirmação da assinatura.
4. Se a loja Feira da Família já existia, mantenha seu vínculo atual em `public.stores.owner_id`. Para uma instalação nova, crie a primeira conta em **Authentication → Users** e vincule-a à loja inicial pelo ID em `auth.users`.
5. Configure a URL do site em **Authentication → URL Configuration** e permita os endereços de redirecionamento usados no desenvolvimento e na publicação. Isso é necessário para confirmar novos e-mails.
6. Reinicie o servidor (`npm run dev`). Cada pessoa poderá abrir o painel, criar uma conta, confirmar o e-mail se solicitado, entrar e cadastrar uma loja. A conta fica vinculada a uma única loja; as regras do banco restringem os dados pelo responsável da loja.

Use somente a chave pública/anon no frontend. Nunca coloque a chave `service_role` no aplicativo. Não configure o Supabase até estar pronto para ativar a proteção: o modo de prévia deixa o painel aberto.

Se a criação da loja retornar `42501` ou “permission denied for table stores”, confirme que a migration `20261205230000_multi_tenant_accounts.sql` foi executada depois das duas migrations anteriores. Ela libera a inserção somente para contas autenticadas e aplica a política de propriedade.

## Configurar a assinatura mensal do painel

1. Crie a aplicação **Assinaturas** no Mercado Pago e use as credenciais de **teste**. Crie também um usuário comprador de teste no Mercado Pago; o checkout de teste precisa usar esse comprador. Não coloque o Access Token em variáveis `VITE_*`, no frontend ou no Git.
2. No projeto Supabase, aplique `supabase/migrations/20261210210000_subscription_billing_gate.sql` somente depois das migrations anteriores. Essa migration passa a exigir pagamento imediatamente para abrir o painel; teste o fluxo com as credenciais de teste antes de trocar para produção.
3. Vincule o projeto à CLI do Supabase (`supabase link --project-ref <ref-do-projeto>`) e publique as funções:

   ```powershell
   supabase functions deploy create-subscription
   supabase functions deploy mercadopago-webhook
   ```

   A configuração em `supabase/config.toml` mantém a função de checkout autenticada e permite que o Mercado Pago chame o webhook.
4. Em **Supabase → Edge Functions → Secrets**, configure `MERCADOPAGO_ACCESS_TOKEN` com o Access Token do ambiente selecionado no Mercado Pago, `MERCADOPAGO_TEST_PAYER_EMAIL` com o e-mail do comprador de teste criado no Mercado Pago, `MERCADOPAGO_WEBHOOK_SECRET` com a chave secreta de notificações do Mercado Pago, `BILLING_MONTHLY_AMOUNT` como `0.50`, `APP_ORIGIN` como a origem do site (por exemplo `https://feirafamilia.com.br`) e `APP_RETURN_URL` como o endereço completo do painel após o checkout (por exemplo `https://feirafamilia.com.br/painel/feira-da-familia/`). Enquanto `MERCADOPAGO_TEST_PAYER_EMAIL` estiver configurado, a função usa esse comprador; remova esse segredo ao passar para produção, quando será usado o e-mail da conta autenticada. O prefixo `APP_USR-` pode aparecer em credenciais de teste e produção; confira o seletor de ambiente antes de copiar o token. O vínculo da assinatura à conta do painel é feito pelo servidor. As Edge Functions usam a URL e as chaves de projeto fornecidas pelo Supabase; não coloque chaves privadas em variáveis `VITE_*` nem no site.
5. No painel de desenvolvedores do Mercado Pago, configure as notificações da aplicação para o endereço `https://<ref-do-projeto>.supabase.co/functions/v1/mercadopago-webhook` e habilite **Planos e assinaturas** (`subscription_preapproval` e `subscription_authorized_payment`). Use a chave secreta de notificações correspondente como `MERCADOPAGO_WEBHOOK_SECRET`.
6. Para mostrar o preço correto, configure `VITE_BILLING_MONTHLY_AMOUNT=0.50` em `.env.local` e `.env.pages-supabase.local`; no GitHub Actions, configure o mesmo valor no secret `VITE_BILLING_MONTHLY_AMOUNT`. Esse valor é somente para exibição; a cobrança usa exclusivamente `BILLING_MONTHLY_AMOUNT` no Supabase.

O checkout de assinatura do Mercado Pago oferece os meios habilitados para a conta, incluindo Pix quando disponível. O painel só é liberado depois que as notificações assinadas confirmarem a assinatura e o pagamento. Para produção, troque o Access Token de teste por uma credencial de produção e altere os dois valores mensais para `50.00`; publique o site novamente para atualizar o valor exibido.

## Lançar primeiro a página pública

O primeiro build público (`npm run build:pages`) gera uma página de apresentação da Feira da Família sem painel administrativo, login ou dependência do Supabase. Como o catálogo real ainda não foi conectado, essa página informa que a vitrine está em preparação e não aceita pedidos.

## Publicar a vitrine conectada

Depois de executar as migrations, vincular a conta responsável e cadastrar os dados reais da loja e do catálogo, use `npm run build:pages:supabase` para gerar a vitrine com catálogo remoto e envio de pedidos validado pelo banco. O painel com login fica em `/painel/feira-da-familia`; a página inicial continua sendo a loja pública. O build requer as variáveis em `.env.pages-supabase.local`.

O build Supabase publica a vitrine da Feira da Família em `/feira-delivery/` e o painel administrativo em `/feira-delivery/painel/feira-da-familia/`. Ambos usam a mesma configuração Supabase; clientes podem comprar sem entrar no painel.

## Publicar no GitHub Pages

O endereço gratuito da Feira da Família é <https://joaovitor123-dev.github.io/feira-delivery/>; o painel de entrada/cadastro fica em <https://joaovitor123-dev.github.io/feira-delivery/painel/feira-da-familia/>. Cada nova loja tem sua própria vitrine em `https://joaovitor123-dev.github.io/feira-delivery/<identificador>/`. O workflow `.github/workflows/pages.yml` publica o site automaticamente quando há um push para `main`. No repositório, configure **Settings → Pages → Build and deployment → Source: GitHub Actions**.

Crie os secrets `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` em **Settings → Secrets and variables → Actions** antes de publicar; sem eles, o workflow para em vez de publicar uma página de prévia. Configure também `VITE_BILLING_MONTHLY_AMOUNT` para exibir o preço correto. Use somente a chave `publishable`/anon — nunca `service_role` — e execute o workflow em **Actions → Deploy public storefront → Run workflow**.

O app oculta a página quando detecta que foi aberta dentro de um `iframe`, como mitigação contra clickjacking. O GitHub Pages não permite configurar cabeçalhos HTTP personalizados; para uma proteção mais forte, publique atrás de um serviço que envie `Content-Security-Policy: frame-ancestors 'none'` e `X-Frame-Options: DENY`.

## Limitações desta versão

O build inicial é uma página de apresentação; não recebe pedidos nem mostra catálogo. Com Supabase, catálogo, ofertas, pedidos, despesas e configurações são sincronizados; sem as variáveis, o painel local continua em modo de prévia e salva dados apenas no navegador. O site não processa cobranças.

No financeiro, somente pedidos com pagamento confirmado pelo responsável entram no faturamento; o status de entrega não é usado como confirmação financeira. O custo unitário é capturado no item quando o pedido é criado, e mudanças nas taxas/custos da loja valem para confirmações futuras. Pedidos e despesas anteriores à migração não têm custos históricos confiáveis: custos de itens antigos aparecem como não cadastrados em vez de serem inventados. Cancelamentos de pedidos já pagos geram estornos no livro de caixa; excluir um pedido antigo não apaga seu histórico financeiro. A limpeza do fluxo de caixa apenas arquiva as movimentações na visualização e mantém os registros auditáveis no banco. A assinatura integrada protege o painel administrativo; os pagamentos dos pedidos da loja continuam sendo registrados separadamente pelo responsável.

Em um endereço HTTPS (ou `localhost` durante o desenvolvimento), abra o app no navegador do celular e use a opção **Adicionar à tela inicial** para instalá-lo.
