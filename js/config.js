/* =========================================================================
 * config.js — Configuração do front-end (PDV + Fiados v2)
 * Dados de negócio (empresa, taxas, formas de pagamento, limites) ficam no
 * servidor e são editados em Configurações. Aqui só o necessário para conectar.
 * ========================================================================= */
window.APP_CONFIG = {
  APP_NAME: 'PDV + Fiados',
  VERSION: '2.0.0',

  /* Client ID OAuth (Google Cloud › Google Auth Platform › Clientes). */
  GOOGLE_CLIENT_ID: '292400696874-1skdmsr1a6cup6eabvt26ms0v72robi6.apps.googleusercontent.com',

  /* URL do servidor Apps Script (Implantar › App da Web, termina em /exec).
   * Se ficar vazio, o app pede na tela de login e guarda no aparelho. */
  BACKEND_URL: '',

  /* Unidades: tudo é convertido para uma base (g, ml, un). */
  UNITS: {
    kg: { base: 'g', f: 1000 },
    g: { base: 'g', f: 1 },
    L: { base: 'ml', f: 1000 },
    ml: { base: 'ml', f: 1 },
    un: { base: 'un', f: 1 }
  },

  EXPENSE_CATEGORIES: ['Aluguel', 'Energia', 'Água', 'Gás', 'Salários', 'Pró-labore', 'Embalagens', 'Limpeza', 'Marketing', 'Manutenção', 'Impostos', 'Internet/Telefone', 'Outros'],

  FORMA_TIPOS: { dinheiro: 'Dinheiro (com troco)', pix: 'PIX (QR Code)', cartao: 'Cartão (maquininha)', outro: 'Outro (confirmação simples)' },

  /* Intervalo do envio automático de operações pendentes (sem internet). */
  OUTBOX_RETRY_MS: 20000,
  /* Pings para manter a sessão viva enquanto há uso. */
  KEEPALIVE_MS: 8 * 60 * 1000
};
