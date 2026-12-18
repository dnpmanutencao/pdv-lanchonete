# 🍦🍔 PDV Lanchonete & Sorveteria — ERP estático, custo zero

ERP/PDV 100% estático (HTML + CSS + JS puro) hospedado no **GitHub Pages**.
Cada cliente entra com a **própria conta Google**: o banco de dados é uma
**Planilha Google** e os arquivos (logo, comprovantes) ficam numa **pasta no
Drive dele**. Sem servidor, sem mensalidade, sem dados de terceiros no seu repositório.

## Módulos

| Módulo | O que faz |
|---|---|
| **Empresa** | Login OAuth Google, dados cadastrais, chave PIX, logo no Drive, taxas de débito/crédito/PIX, bobina 58/80 mm |
| **Estoque** | Produtos de **revenda** (custo, preço, estoque, mínimo, entrada com custo médio) e **fabricados** com **ficha técnica** de insumos (kg/g/L/ml/un). A venda baixa os insumos e calcula o **CMV** |
| **PDV** | Dinheiro com troco, **PIX com QR Code** (BR Code + CRC16), débito/crédito com taxa, **caderneta**. Venda por unidade ou por quilo (balança) |
| **Caderneta** | Cliente com **limite** e **prazo**; a venda valida o limite e débitos vencidos, calcula o vencimento, imprime **cupom térmico** com assinatura e QR PIX, abre **WhatsApp** (`wa.me`); baixa parcial ou **quitação** com **comprovante** salvo no Drive e recibo |
| **Relatórios** | Caixa por forma de pagamento, estoque baixo, **curva ABC**, despesas e **DRE** com exportação CSV |

**DRE:** Receita Bruta − Taxas = Receita Líquida − CMV = Lucro Bruto − Despesas = **Resultado Líquido**

## Estrutura

```
index.html          # casca da aplicação
styles.css          # layout + impressão térmica (@media print 58/80 mm)
deploy.sh           # cria repo, commita, faz push e ativa o GitHub Pages
js/config.js        # constantes: tabelas, unidades, formas de pagamento, padrões
js/googleApi.js     # OAuth (Google Identity Services), Drive, Sheets e camada Db
js/paymentService.js# camada ISOLADA de pagamentos (PIX, dinheiro, cartão/terminal, caderneta)
js/caderneta.js     # vendas a prazo, cobrança, baixa/quitação
js/pdv.js           # frente de caixa, cupom, WhatsApp
js/relatorios.js    # caixa, ABC, estoque baixo, despesas, DRE
js/app.js           # utilitários, UI, impressão, Empresa, Estoque, roteador
```

## 1) Google Cloud — Client ID (≈5 min, grátis)

1. Acesse <https://console.cloud.google.com/> e crie um projeto (ex.: `pdv-lanchonete`).
2. **APIs e serviços › Biblioteca**: ative **Google Sheets API** e **Google Drive API**.
3. **APIs e serviços › Tela de consentimento OAuth** (Google Auth Platform):
   tipo **Externo**; preencha nome do app e e-mail; em **Público-alvo** adicione
   os e-mails dos donos como **usuários de teste** (ou publique o app).
   Escopos usados: `drive.file`, `openid`, `email`, `profile` — nenhum é sensível,
   então não exige verificação do Google.
4. **Credenciais › Criar credenciais › ID do cliente OAuth › Aplicativo da Web**.
   Em **Origens JavaScript autorizadas** adicione `https://SEU-USUARIO.github.io`
   (e `http://localhost:8080` para testes locais). Não precisa de URI de redirecionamento.
5. Copie o **Client ID** (`....apps.googleusercontent.com`) e:
   - cole em `GOOGLE_CLIENT_ID` em `js/config.js` (vale para todos os aparelhos), **ou**
   - deixe vazio e cole na tela de login (fica salvo no navegador).

> Um único Client ID serve para vários clientes: cada dono entra com a própria
> conta Google e o app cria a planilha e a pasta **no Drive dele**.
> Com o app em modo "Teste", só os usuários de teste conseguem entrar (até 100).

## 2) GitHub Pages — publicar

Pré-requisitos: [git](https://git-scm.com) e [GitHub CLI](https://cli.github.com).

```bash
cd pdv-lanchonete
chmod +x deploy.sh
./deploy.sh pdv-lanchonete          # público (Pages grátis)
# ./deploy.sh pdv-lanchonete private  # Pages em privado exige plano pago
```

O script faz login no `gh` se necessário, cria o repositório, commita, faz push,
ativa o Pages (branch `main`, pasta raiz) e mostra a URL
`https://SEU-USUARIO.github.io/pdv-lanchonete/`. Para atualizar depois, rode o mesmo comando.

Teste local: `python3 -m http.server 8080` e abra `http://localhost:8080`.

## 3) Primeiro uso

1. **Entrar com Google** → o app cria no seu Drive a pasta *PDV Lanchonete - Arquivos*
   e a planilha *PDV Lanchonete - Banco de Dados* (abas Empresa, Produtos, Insumos,
   Fichas, Clientes, Vendas, Itens, Caderneta, Despesas).
2. **Empresa**: dados, chave PIX, taxas, logo, largura da bobina → *Testar impressão*.
3. **Estoque**: cadastre insumos (ex.: *Leite* em L, *Açaí* em kg, *Casquinha* em un),
   produtos de revenda e fabricados (monte a ficha técnica por 1 un ou 1 kg).
4. **Caderneta**: cadastre clientes com limite e prazo.
5. **PDV**: venda!

### Impressora térmica
Use o driver da impressora (Bematech, Elgin, Epson, POS-58/80 genérica) e,
na janela de impressão do navegador: tamanho de papel da bobina, **margens: nenhuma**,
**desmarque "cabeçalhos e rodapés"**. No Chrome dá para pular a janela com o atalho
`--kiosk-printing`.

## Integração com maquininhas (camada isolada)

O PDV só chama `PaymentService.charge(method, ctx)`. Para trocar a confirmação manual
por uma integração (TEF, API da adquirente, app de pagamento por deep link), crie um
arquivo carregado depois de `paymentService.js` e registre um adapter:

```js
PaymentService.setTerminal({
  id: 'minha-adquirente',
  nome: 'Point / TEF da adquirente',
  async charge({ amount, type, installments, saleId }) {
    // chame a API/SDK/backend da adquirente aqui
    const r = await fetch('https://seu-backend/cobrar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, type, installments, ref: saleId })
    }).then((x) => x.json());
    return { approved: r.status === 'approved', transacao: r.nsu, parcelas: installments, message: r.message };
  },
  async cancel(transacao) { return { ok: true }; }
});
```

Também dá para substituir qualquer forma de pagamento com
`PaymentService.registerProvider('pix', { charge: async (ctx) => ({ transacao: '...' }) })`
(ex.: PIX dinâmico com confirmação automática via backend do PSP).
Chaves secretas de API **nunca** devem ir para o front-end estático: use um backend/serverless.

## Regras de negócio

- **CMV**: revenda = custo médio × qtd; fabricado = Σ(custo do insumo × qtd convertida da ficha) × qtd vendida. Fica gravado em cada item (histórico não muda se o custo mudar depois).
- **Taxas**: aplicadas pelo percentual cadastrado em Empresa para débito, crédito e PIX; recebimentos da caderneta por cartão/PIX também geram taxa.
- **Caderneta**: saldo = compras − pagamentos; pagamentos abatem as compras mais antigas (FIFO) para calcular vencidos. Venda bloqueada se ultrapassar o limite; com débito vencido exige autorização.
- **Receita**: venda na caderneta entra na DRE na data da venda (regime de competência); no Caixa só entra quando recebida.
- Vendas, itens e lançamentos da caderneta são somente *append* na planilha (histórico imutável).

## Limitações

- Emite **cupom não fiscal** (sem NFC-e/SAT).
- O acesso Google expira a cada 1 hora; o app pede para reconectar com um clique.
- Pensado para um caixa por vez. Com dois caixas simultâneos, use ⟳ (recarregar) antes de editar cadastros.
- Não renomeie abas/cabeçalhos da planilha. Backup: *Arquivo › Fazer download* na planilha.
