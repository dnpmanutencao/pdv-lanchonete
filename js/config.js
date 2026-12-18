/* =========================================================================
 * config.js — Configuração global do ERP/PDV Lanchonete & Sorveteria
 * Tudo o que é "constante de negócio" fica aqui.
 * ========================================================================= */
window.APP_CONFIG = {
  APP_NAME: 'PDV Lanchonete & Sorveteria',
  VERSION: '1.0.0',

  /* Client ID OAuth do Google Cloud (tipo "Aplicativo da Web").
   * Pode ficar vazio: nesse caso o app pede o Client ID na tela de login
   * e guarda no navegador (localStorage). Preencher aqui evita digitar
   * em cada dispositivo. */
  GOOGLE_CLIENT_ID: '292400696874-1skdmsr1a6cup6eabvt26ms0v72robi6.apps.googleusercontent.com',

  /* drive.file = o app só enxerga arquivos que ele mesmo criou no Drive
   * do dono. A Sheets API aceita esse escopo para planilhas criadas pelo app,
   * então não é preciso o escopo sensível "spreadsheets". */
  SCOPES: [
    'https://www.googleapis.com/auth/drive.file',
    'openid',
    'email',
    'profile'
  ],
  REQUIRED_SCOPE: 'https://www.googleapis.com/auth/drive.file',

  DB_TITLE: 'PDV Lanchonete - Banco de Dados',
  FOLDER_TITLE: 'PDV Lanchonete - Arquivos',
  APP_PROPERTY: 'erpPdvLanchonete',

  /* Tabelas (abas da planilha) e suas colunas, na ordem. */
  TABLES: {
    Empresa:   ['chave', 'valor'],
    Produtos:  ['id', 'tipo', 'nome', 'categoria', 'unidade', 'custo', 'preco', 'estoque', 'estoqueMin', 'ativo'],
    Insumos:   ['id', 'nome', 'unidade', 'custo', 'estoque', 'estoqueMin'],
    Fichas:    ['produtoId', 'insumoId', 'quantidade', 'unidade'],
    Clientes:  ['id', 'nome', 'telefone', 'limite', 'prazoDias', 'ativo', 'obs'],
    Vendas:    ['id', 'data', 'clienteId', 'forma', 'subtotal', 'desconto', 'bruto', 'taxa', 'liquido', 'cmv', 'recebido', 'troco', 'vencimento', 'transacao', 'operador'],
    Itens:     ['vendaId', 'data', 'produtoId', 'nome', 'quantidade', 'unidade', 'preco', 'total', 'cmv'],
    Caderneta: ['id', 'data', 'clienteId', 'tipo', 'valor', 'taxa', 'vendaId', 'vencimento', 'forma', 'comprovante', 'obs'],
    Despesas:  ['id', 'data', 'descricao', 'categoria', 'valor', 'forma']
  },

  /* Unidades: tudo é convertido para uma base (g, ml, un). */
  UNITS: {
    kg: { base: 'g', f: 1000 },
    g:  { base: 'g', f: 1 },
    L:  { base: 'ml', f: 1000 },
    ml: { base: 'ml', f: 1 },
    un: { base: 'un', f: 1 }
  },

  PRODUCT_UNITS: ['un', 'kg'],

  PAYMENT_METHODS: {
    dinheiro: 'Dinheiro',
    pix: 'PIX',
    debito: 'Débito',
    credito: 'Crédito',
    caderneta: 'Caderneta'
  },

  /* Formas aceitas para receber pagamentos da caderneta e pagar despesas */
  RECEIVE_METHODS: ['dinheiro', 'pix', 'debito', 'credito'],

  EXPENSE_CATEGORIES: ['Aluguel', 'Energia', 'Água', 'Gás', 'Salários', 'Pró-labore', 'Embalagens', 'Limpeza', 'Marketing', 'Manutenção', 'Impostos', 'Internet/Telefone', 'Outros'],

  EMPRESA_DEFAULTS: {
    nome: 'Minha Lanchonete',
    fantasia: '',
    cnpj: '',
    telefone: '',
    endereco: '',
    cidade: '',
    pixChave: '',
    pixNome: '',
    pixCidade: '',
    logoFileId: '',
    taxaDebito: 1.99,
    taxaCredito: 4.99,
    taxaPix: 0,
    cupomLargura: '80',
    mensagemCupom: 'Obrigado pela preferência! Volte sempre.',
    prazoPadrao: 30,
    limitePadrao: 200
  }
};
