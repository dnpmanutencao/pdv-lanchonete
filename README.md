# ☕ PDV + Fiados — v2

Sistema de **vendas e controle de fiados** para cafeteria, lanchonete e sorveteria.
Custo zero: front-end no **GitHub Pages** e servidor + banco no **Google Apps Script + Google Planilhas** da conta do dono.

- **App:** https://dnpmanutencao.github.io/pdv-lanchonete/
- **Servidor:** `apps-script/Code.gs`, instalado uma vez na conta Google do estabelecimento.

## Arquitetura

```
Celular / tablet / PC (navegador)
   │  Login Google individual (ID token)
   ▼
GitHub Pages ── HTTPS ──► Apps Script (executa como o DONO)
                               │  confere sessão, perfil, regras,
                               │  chave anti-duplicidade e grava auditoria
                               ▼
                         Planilha do dono (banco)  +  Drive (comprovantes, backups)
```

- Funcionários **não têm acesso à planilha**. Tudo passa pelo servidor, que aplica as permissões.
- Movimentações financeiras **nunca são apagadas nem editadas**. A correção é feita por cancelamento ou estorno, com motivo, responsável, data e hora.
- O servidor só aceita login com o Client ID deste app, e só de e-mails cadastrados em **Configurações › Usuários**.

## Instalação do servidor (uma vez, ~10 min)

1. Com a conta Google **do dono**, crie uma planilha nova em sheets.new, por exemplo com o nome *Vai um Café - Sistema*.
2. Abra **Extensões › Apps Script**, apague o código de exemplo e cole todo o conteúdo de `apps-script/Code.gs`. Salve.
3. No topo, escolha a função **`instalar`** e clique em **Executar**. Autorize com a conta do dono (avançado › acessar projeto).
   Isso cria as abas, cadastra o dono como administrador e agenda o **backup diário (3h)** e o **teste semanal de restauração**.
4. Clique em **Implantar › Nova implantação › ⚙ › App da Web**:
   - *Executar como:* **Eu**
   - *Quem pode acessar:* **Qualquer pessoa**

   Mesmo com "Qualquer pessoa", só entra quem tiver login Google válido e estiver cadastrado. Essa opção apenas permite que o navegador alcance o servidor.
5. Copie a **URL do app da Web** (termina em `/exec`). Ela é colada na tela de login do app, uma vez por aparelho, ou fica fixa em `js/config.js › BACKEND_URL`.
6. Entre no app com a conta do dono e vá em **Configurações**:
   - **Empresa:** dados, PIX, logotipo e cor.
   - **Pagamentos:** formas e taxas.
   - **Regras do fiado:** prazo, limite, alertas e tempo de sessão.
   - **Usuários:** cadastre cada funcionário pelo e-mail Google.
   - **Meu PIN:** o PIN de autorização do administrador.
7. No Google Cloud › Google Auth Platform › **Público-alvo › Usuários de teste**, adicione os e-mails dos funcionários (necessário enquanto o app estiver "em teste").

> **Atualizar o servidor:** cole o novo `Code.gs` e use **Implantar › Gerenciar implantações › Editar › Nova versão**. Assim a URL não muda. As atualizações só **acrescentam** colunas e nunca apagam histórico.

## Perfis

| Ação | Funcionário | Administrador |
|---|---|---|
| Vender, lançar fiado, registrar pagamento | ✅ | ✅ |
| Cadastrar e editar cliente (nome, apelido, telefone, CPF, obs.) | ✅ | ✅ |
| Limite, prazo, ativar/inativar, bloquear, anonimizar cliente | — | ✅ |
| Exceções (limite estourado, cliente bloqueado, conta vencida) | com **PIN do admin** | confirma |
| Cancelar lançamento / estornar pagamento | com **PIN do admin** | ✅ (com motivo) |
| Produtos, preços, estoque, fichas técnicas | — | ✅ |
| Relatórios, DRE, exportação, despesas | — | ✅ |
| Usuários, configurações, backup/restauração, auditoria | — | ✅ |

## Atendimento à especificação "Controle de contas fiadas — Vai um Café"

| # | Item | Situação |
|---|---|---|
| 1 | Cadastro com nome, apelido, telefone/WhatsApp, observações, data de criação, CPF opcional (validado) | ✅ |
| 1 | Busca por nome, apelido ou telefone; alerta de possível duplicado; CPF repetido bloqueado | ✅ |
| 1 | Editar, ativar/inativar, histórico completo; limite individual; bloquear/desbloquear sem apagar histórico | ✅ |
| 2 | Lançamento rápido: cliente → produtos → quantidades → total → confirmar | ✅ |
| 2 | Cadastro e alteração de produtos e preços; vários produtos por compra; observação; item avulso com justificativa obrigatória | ✅ |
| 2 | Data, hora e funcionário registrados automaticamente pelo servidor | ✅ |
| 2 | **Preço congelado:** cada item guarda o preço do momento da venda | ✅ (testado) |
| 3 | Extrato com produtos, quantidades, preço unitário, totais, data/hora e responsável; pagamentos com forma e quem recebeu | ✅ |
| 3 | Total consumido, total pago, saldo; filtro por período; extrato em cupom, A4/PDF e WhatsApp | ✅ |
| 3 | **Sem exclusão:** cancelamento/estorno mantém o original, o responsável, a data e o motivo | ✅ (testado) |
| 4 | Pagamento integral ou parcial; formas configuráveis (dinheiro, PIX, débito, crédito, outras) | ✅ |
| 4 | Valor, data/hora, forma, responsável e observação; saldo atualizado na hora | ✅ |
| 4 | Anti-duplicidade: chave única por operação, trava no servidor, alerta de pagamento igual em X minutos e confirmação antes de gravar | ✅ (testado) |
| 4 | Aviso "registre só após confirmar o recebimento" | ✅ |
| 5 | Comprovante de compra, recibo de pagamento e extrato (cupom 58/80 mm, A4/PDF, WhatsApp) com nome da empresa, cliente, período, movimentos, saldo e data/hora de geração | ✅ |
| 6 | Painel: total a receber, clientes com dívida, fiados do dia, recebido do dia, vencidas e próximas do vencimento | ✅ |
| 6 | Lista com nome, telefone, saldo, última compra, último pagamento e situação; ordenação por maior dívida, tempo sem pagar e nome | ✅ |
| 7 | Limite por cliente ou sem limite; alerta de proximidade (%) e de ultrapassagem; vencimento configurável; dias em aberto; filtro de contas antigas | ✅ |
| 7 | Exceções só com autorização administrativa (PIN), registrada | ✅ (testado) |
| 8 | Login individual (Google); perfis funcionário/administrador; operações sensíveis restritas no servidor | ✅ (testado) |
| 8 | Auditoria: quem, quando, o quê, valor anterior/novo (antes/depois) e motivo | ✅ |
| 9 | Relatórios por dia, semana, mês e período: pendentes, fiados, pagamentos, maiores saldos, vencidas, sem movimentação | ✅ |
| 9 | Filtro por cliente e funcionário; relatório por responsável | ✅ |
| 9 | Exportação em PDF e Excel; exportação completa dos dados | ✅ |
| 10 | Login Google, sem senhas guardadas no sistema; PIN guardado com hash e salt; HTTPS; sessão expira por inatividade | ✅ |
| 10 | Registro de acessos (inclusive negados) e operações | ✅ |
| 10 | Backup automático diário em pasta separada (30 cópias), teste semanal automático de restauração, restauração pelo app com backup de segurança antes | ✅ |
| 10 | LGPD: CPF opcional, acesso restrito, anonimização de cliente sem saldo (mantém o financeiro) | ✅ |
| 11 | Interface com botões grandes, touchscreen, computador, tablet e celular | ✅ |
| 11 | **Internet:** veja "Funcionamento sem internet" abaixo | ✅ |
| 12 | Critérios de aceite | ver "Testes" |

**Futuras melhorias** (não incluídas nesta versão): lembretes e extratos enviados automaticamente, portal de consulta do cliente. O envio pelo WhatsApp hoje é manual, por um botão, sem custo.

### Funcionamento sem internet

O sistema **precisa de internet para gravar**. Se a conexão cair durante um lançamento ou pagamento:

1. O app tenta de novo algumas vezes com a **mesma chave única** da operação.
2. Se continuar sem conexão, a operação fica guardada no aparelho ("1 pendente" no topo) e é reenviada sozinha quando a internet voltar.
3. O servidor reconhece a chave e **nunca grava a mesma operação duas vezes**. Nada se perde e nada se duplica.

Consultas mostram os dados carregados na última conexão.

### Respostas da seção 13

- **Exclusividade e titularidade:** a instalação é exclusiva do estabelecimento. A planilha, os backups e os comprovantes ficam **no Google Drive do dono**, que é o titular dos dados.
- **Armazenamento e segurança:** infraestrutura Google (Planilhas/Drive/Apps Script), HTTPS, login Google, permissões aplicadas no servidor, auditoria, sessão com expiração.
- **Custos:** sem mensalidade de hospedagem ou licença. Usa as cotas gratuitas do Google, suficientes para um estabelecimento. Suporte e manutenção, se houver, são combinados à parte.
- **Backups:** automáticos e diários (feitos pelo próprio Google Apps Script), com teste semanal. A recuperação pelo app leva minutos.
- **Fim do contrato:** os dados já estão com o estabelecimento (planilha própria). Também há exportação completa em Excel a qualquer momento.

## Testes

`tests/` (fora do site) contém a bateria automática usada antes da entrega, com 44 verificações, incluindo:

- Cliente com várias compras de produtos e quantidades diferentes.
- Alteração de preço sem afetar vendas antigas.
- Pagamento parcial seguido de quitação.
- Cancelamento que mantém o registro original.
- Funcionário bloqueado em função administrativa.
- Pagamento duplicado barrado.
- Reenvio após queda de internet sem duplicar.
- Exceção com PIN.
- Auditoria completa.
- Proteção contra fórmula maliciosa na planilha.

Para validar na instalação real, siga o roteiro da seção 12 da especificação. Backup e restauração são testados em **Configurações › Backup e dados**.

## Arquivos

```
index.html, styles.css          interface (design responsivo, impressão térmica e A4)
js/config.js                    Client ID, URL do servidor, unidades
js/googleApi.js                 login Google, cliente do servidor, fila offline, Store
js/paymentService.js            camada isolada de cobrança (dinheiro, PIX/QR, cartão, outras)
js/caderneta.js                 fiados: clientes, situação, extrato, recebimentos, comprovantes
js/pdv.js                       vender / lançar fiado
js/relatorios.js                relatórios, DRE, ABC, exportação Excel/PDF
js/app.js                       núcleo de UI, painel, estoque, configurações, inicialização
apps-script/Code.gs             servidor (regras, permissões, auditoria, backup)
deploy.sh                       publicação no GitHub Pages
```

## Integração com maquininha

A cobrança está isolada em `PaymentService`. Para usar TEF ou maquininha integrada, registre um adaptador:

```js
PaymentService.setTerminal({
  id: 'minha-adquirente', nome: 'TEF',
  async charge({ amount, forma, installments, saleId }) {
    // chamar SDK/backend da adquirente
    return { approved: true, transacao: 'NSU123', parcelas: 1 };
  }
});
```

Chaves secretas de adquirentes nunca devem ficar no front-end. Use o Apps Script ou outro backend.
