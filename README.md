# Feira Delivery

Aplicativo web responsivo e instalável (PWA) com vitrine pública para clientes e painel privado para o responsável pela loja.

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

Pedidos de entrega avançam por **Recebido → Em preparo → Saiu para entrega → Concluído**; retiradas passam por **Recebido → Em preparo → Pronto para retirada → Concluído**. A visão geral considera apenas pedidos criados no dia, enquanto relatórios e produtos mais vendidos usam o histórico completo.

Em **Ofertas**, crie descontos de 1% a 90% para produtos disponíveis, edite o percentual, pause/ative ou remova a promoção. O preço promocional aparece na vitrine e na sacola, e o pedido registra o preço aplicado. As ofertas são salvas separadamente para cada loja neste dispositivo.

Em **Minha loja**, use **Configurar/Editar** no item de horário de funcionamento para salvar o texto exibido na vitrine pública. Em **Mais → Configurações**, cadastre a chave Pix da loja; ela aparece aos clientes quando escolhem Pix e pode ser copiada no checkout. O comprovante anexado aparece nos pedidos recentes da **Visão geral** e na página **Pedidos**. Em **Mais → Financeiro**, registre despesas por valor, categoria e data; o faturamento soma os pedidos registrados e o lucro é estimado subtraindo as despesas. Os relatórios mostram vendas, ticket médio, status e produtos vendidos; as configurações permitem editar nome, descrição, WhatsApp, chave Pix e horário da loja.

Os dados locais são separados por identificador da loja: a Feira da Família usa `feira-da-familia`; outras vitrines podem ser abertas por `/<identificador>` e seus painéis de prévia por `/painel/<identificador>`. Os dados antigos da Feira da Família são migrados para o espaço dela sem apagar as chaves originais.

## Configurar o login privado

1. Crie um projeto no Supabase e habilite o provedor **Email** em Authentication.
2. Desative o cadastro público de usuários e crie o usuário do responsável em **Authentication → Users**.
3. Copie `.env.example` para `.env.local` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` com os valores do projeto.
4. Reinicie o servidor (`npm run dev`). Com o Supabase configurado, o painel exigirá login com a conta criada.

Use somente a chave pública/anon no frontend. Nunca coloque a chave `service_role` no aplicativo. Não configure o Supabase até estar pronto para ativar a proteção: o modo de prévia deixa o painel aberto.

## Limitações desta versão

O catálogo, as ofertas, as despesas, as configurações, a taxa de entrega, os pedidos e os comprovantes Pix ainda são salvos no armazenamento local do navegador. Portanto, os dados não são compartilhados entre dispositivos e pedidos/comprovantes enviados por clientes em outros aparelhos não aparecem no painel. Os comprovantes são imagens compactadas e ficam anexados ao pedido no dispositivo; uma operação multi-loja real exige backend com associação de cada registro à loja e políticas RLS. O lucro exibido é estimado com base nos pedidos e despesas lançados; o pagamento é combinado com a loja e o app não processa cobranças.

Em um endereço HTTPS (ou `localhost` durante o desenvolvimento), abra o app no navegador do celular e use a opção **Adicionar à tela inicial** para instalá-lo.
