#!/usr/bin/env node
/**
 * Suite de testes automatizados de regressão — Planejamento Financeiro (Cristian & Pedro)
 * Zero dependências externas (usa apenas Node.js nativo + lib/xlsx.full.min.js + app.js).
 *
 * Executar com:
 *   node tests/run-tests.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const XLSX = require(path.join(ROOT, 'lib/xlsx.full.min.js'));
const APP_SRC = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

function createAppContext() {
  const store = new Map();
  const elements = new Map();
  const makeEl = (id = '') => ({
    id,
    innerHTML: '',
    textContent: '',
    value: '',
    selectedOptions: [{ text: 'Casal (tudo)' }],
    checked: false,
    hidden: false,
    open: false,
    dataset: {},
    style: {},
    classList: {
      _s: new Set(),
      add(...c) { c.forEach(x => this._s.add(x)); },
      remove(...c) { c.forEach(x => this._s.delete(x)); },
      toggle(c, f) { if (f === undefined) { this._s.has(c) ? this._s.delete(c) : this._s.add(c); } else if (f) this._s.add(c); else this._s.delete(c); },
      contains(c) { return this._s.has(c); }
    },
    addEventListener() {},
    removeEventListener() {},
    querySelector(sel) { return (sel === '#guide-close' || sel === '#guide-done') ? makeEl(sel) : null; },
    querySelectorAll() { return []; },
    getContext() { return {}; },
    closest() { return null; },
    setAttribute() {},
    getAttribute() { return ''; },
    focus() {},
    select() {},
    click() {}
  });
  for (const id of ['main', 'tabs', 'mob-bar', 'mob-nav', 'view', 'sync', 'meta', 'qmodal', 'theme-btn', 'help-btn', 'menu-btn', 'nav-close', 'nav-backdrop', 'mob-menu-btn', 'fab-add', 'drawer-guide-btn', 'drawer-user', 'nav-more']) {
    elements.set(id, makeEl(id));
  }

  class MockChart {
    constructor() {}
    destroy() {}
  }
  MockChart.defaults = {
    font: {},
    borderColor: '',
    color: '',
    plugins: { legend: { labels: {} } },
    elements: { bar: {} }
  };

  const sandbox = {
    console,
    Math,
    Date,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    Error,
    Promise,
    Uint8Array,
    ArrayBuffer,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    structuredClone,
    Intl,
    setTimeout: () => 0,
    clearTimeout: () => {},
    XLSX,
    Chart: MockChart,
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: k => { store.delete(k); }
    },
    navigator: { clipboard: { writeText: async () => {} } },
    location: { origin: 'https://example.test', reload() {} },
    alert: () => {},
    confirm: () => true,
    prompt: () => '',
    Blob: class { constructor(parts) { this.parts = parts; } },
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
    document: {
      documentElement: { dataset: {}, style: { setProperty() {} } },
      body: makeEl('body'),
      getElementById: id => elements.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: tag => makeEl(tag),
      addEventListener() {}
    },
    window: {
      addEventListener() {},
      matchMedia: () => ({ matches: true }),
      print() {}
    }
  };
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(APP_SRC, ctx, { filename: 'app.js' });
  return { ctx, elements };
}

function makeWorkbookBuffer(rows, sheetName = 'Fatura') {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

function approx(actual, expected, msg, tol = 0.015) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg}: esperado ${expected.toFixed(2)}, obtido ${actual.toFixed(2)}`
  );
}

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.stack || err.message}`);
    failed++;
  }
}

console.log('\n=== Suite de Testes — Planejamento Financeiro (v27) ===\n');

// ---------------------------------------------------------------------------
// 1. Parser de faturas (.xlsx), créditos negativos e cartão encerrado
// ---------------------------------------------------------------------------
test('1. Parser de fatura fechada reconcilia R$ 0,00 (mantém "Natura Pagamentos" e créditos negativos, ignora pagamento de fatura)', () => {
  const { ctx } = createAppContext();
  const buf = makeWorkbookBuffer([
    ['Fechada - Dezembro/2026'],
    ['Cartão', 'Vencimento', 'Valor'],
    ['Personnalite The Essential Mastercard - final 7283', '05/12/2026', 'R$ 1.252,07'],
    [],
    ['Data', 'Lançamento', 'Parcelamento', 'Valor'],
    ['10/11/2026', 'Pagamento Com Saldo', '', -15000.0],
    ['11/11/2026', 'Supermercado Verdemar', '', 850.0],
    ['12/11/2026', 'Nat*natura Pagamentossao Paulobra', '', 32.02],
    ['13/11/2026', 'Loja Tech Parcelado', '3 de 10', 450.0],
    ['14/11/2026', 'Estorno Compra Cancelada', '', -79.95]
  ]);
  ctx.__buf = buf;
  const res = vm.runInContext(`
    const imp = parseFaturaBuffer(__buf, 'fatura-fechada-final_7283-dezembro2026.xlsx');
    const sum = +imp.tx.reduce((a, x) => a + x.valor, 0).toFixed(2);
    ({
      fatura: imp.fatura,
      oficial: imp.oficial,
      sum,
      diff: +(sum - imp.oficial).toFixed(2),
      items: imp.tx.map(x => ({ desc: x.desc, valor: x.valor, tipo: x.tipo, cur: x.cur, tot: x.tot })),
      skipped: imp.skipped.length,
      cardFinal: imp.cardFinal,
      cardStatus: imp.cardStatus
    })
  `, ctx);

  assert.equal(res.fatura, '2026-12');
  approx(res.oficial, 1252.07, 'valor oficial');
  approx(res.sum, 1252.07, 'soma lida');
  approx(res.diff, 0, 'diferença de reconciliação');
  assert.equal(res.items.length, 4, 'deve manter 4 itens válidos');
  assert.equal(res.skipped, 1, 'deve ignorar apenas Pagamento Com Saldo');
  assert.ok(res.items.some(x => /natura/i.test(x.desc) && Math.abs(x.valor - 32.02) < 0.01), 'deve manter Natura Pagamentos');
  assert.ok(res.items.some(x => x.valor < 0 && Math.abs(x.valor + 79.95) < 0.01), 'deve preservar estorno negativo');
  const parc = res.items.find(x => x.desc.includes('Loja Tech'));
  assert.equal(parc.tipo, 'parcelada');
  assert.equal(parc.cur, 3);
  assert.equal(parc.tot, 10);
  assert.equal(res.cardFinal, '7283');
  assert.equal(res.cardStatus, 'ativo');
});

test('2. Parser de fatura aberta de cartão encerrado lê "Valor (parcial)", parcelas X/Y e detecta encerrado', () => {
  const { ctx } = createAppContext();
  const buf = makeWorkbookBuffer([
    ['Aberta - Dezembro/2026'],
    ['Cartão', 'Vencimento', 'Valor (parcial)'],
    ['Azul Itau Platinum Visa - final 4798', '05/12/2026', 'R$ 462,10'],
    [],
    ['Data', 'Lançamento', 'Valor'],
    ['06/11/2026', 'Pagamento Efetuado', -462.1],
    ['08/11/2026', 'Azulkswpjb 08/12', 307.94],
    ['10/11/2026', 'Azulkswpjb 11/12', 154.16]
  ]);
  ctx.__buf = buf;
  const res = vm.runInContext(`
    const imp = parseFaturaBuffer(__buf, 'fatura-aberta-final_4798-dezembro2026.xlsx');
    const sum = +imp.tx.reduce((a, x) => a + x.valor, 0).toFixed(2);
    ({
      fatura: imp.fatura,
      oficial: imp.oficial,
      sum,
      diff: +(sum - imp.oficial).toFixed(2),
      items: imp.tx,
      skipped: imp.skipped.length,
      cardFinal: imp.cardFinal,
      cardStatus: imp.cardStatus,
      isAberta: imp.isAberta
    })
  `, ctx);

  assert.equal(res.fatura, '2026-12');
  approx(res.oficial, 462.1, 'valor oficial parcial');
  approx(res.sum, 462.1, 'soma lida');
  approx(res.diff, 0, 'diferença parcial');
  assert.equal(res.items.length, 2);
  assert.equal(res.skipped, 1);
  assert.equal(res.cardFinal, '4798');
  assert.equal(res.cardStatus, 'encerrado');
  assert.equal(res.isAberta, true);
  assert.equal(res.items[0].tipo, 'parcelada');
  assert.equal(res.items[0].cur, 8);
  assert.equal(res.items[0].tot, 12);
});

// ---------------------------------------------------------------------------
// 2. Múltiplos cartões, legado cardId e projeção de cartão encerrado
// ---------------------------------------------------------------------------
test('3. Migração de legado atribui cardId ao cartão principal e preserva cartão encerrado', () => {
  const { ctx } = createAppContext();
  const res = vm.runInContext(`
    const migrated = mig({
      cards: [
        { id: '7283', nome: 'Personnalite 7283', final: '7283', status: 'ativo', pagoPor: 'Cristian' },
        { id: '4798', nome: 'Azul 4798', final: '4798', status: 'encerrado', pagoPor: 'Cristian' }
      ],
      tx: [
        { id: 1, data: '2026-11-10', desc: 'Compra Legado', valor: 1000, tipo: 'variavel', cat: 'Outros', quem: 'Conjunto', fatura: '2026-12', ativo: true, rev: false },
        { id: 2, data: '2026-11-12', desc: 'Natura', valor: 32.02, tipo: 'variavel', cat: 'Outros', quem: 'Cristian', fatura: '2026-12', ativo: true, rev: false, cardId: '7283' },
        { id: 3, data: '2026-11-08', desc: 'Azul Viagem', valor: 307.94, tipo: 'parcelada', cat: 'Viagens', quem: 'Conjunto', fatura: '2026-12', cur: 8, tot: 12, ativo: true, rev: false, cardId: '4798' }
      ],
      off: [],
      settings: { base: '2026-12' }
    });
    migrated.tx.map(x => ({ id: x.id, cardId: x.cardId }))
  `, ctx);

  assert.equal(res[0].cardId, '7283', 'item legado deve receber cardId do cartão ativo principal');
  assert.equal(res[1].cardId, '7283');
  assert.equal(res[2].cardId, '4798', 'item do cartão encerrado deve manter 4798');
});

test('4. Parcelas do cartão encerrado continuam projetando automaticamente ao avançar o mês base e zeram após quitar', () => {
  const { ctx } = createAppContext();
  const res = vm.runInContext(`
    S = mig({
      cards: [
        { id: '7283', nome: 'Personnalite 7283', final: '7283', status: 'ativo', pagoPor: 'Cristian' },
        { id: '4798', nome: 'Azul 4798', final: '4798', status: 'encerrado', pagoPor: 'Cristian' }
      ],
      tx: [
        { id: 10, data: '2026-11-08', desc: 'Azulkswpjb 1', valor: 307.94, tipo: 'parcelada', cat: 'Viagens', quem: 'Conjunto', fatura: '2026-12', cur: 8, tot: 12, ativo: true, rev: false, cardId: '4798' },
        { id: 11, data: '2026-11-10', desc: 'Azulkswpjb 2', valor: 154.16, tipo: 'parcelada', cat: 'Viagens', quem: 'Conjunto', fatura: '2026-12', cur: 11, tot: 12, ativo: true, rev: false, cardId: '4798' },
        { id: 12, data: '2026-12-10', desc: 'Compra Jan Cartao Ativo', valor: 500, tipo: 'variavel', cat: 'Mercado', quem: 'Conjunto', fatura: '2027-01', ativo: true, rev: false, cardId: '7283' }
      ],
      off: [],
      settings: { base: '2027-01', horizon: 12 }
    });
    const mJan = compute(12);
    const closedTx1 = S.tx.find(x => x.id === 10);
    const closedTx2 = S.tx.find(x => x.id === 11);
    ({
      jan_t1: txAmount(closedTx1, 0),
      jan_t2: txAmount(closedTx2, 0),
      fev_t1: txAmount(closedTx1, 1),
      fev_t2: txAmount(closedTx2, 1),
      abr_t1: txAmount(closedTx1, 3),
      mai_t1: txAmount(closedTx1, 4),
      jan_cartao_total: mJan.find(r => r.ym === '2027-01').cartao
    })
  `, ctx);

  approx(res.jan_t1, 307.94, 'parcela 9/12 em jan/27');
  approx(res.jan_t2, 154.16, 'parcela 12/12 em jan/27');
  approx(res.fev_t1, 307.94, 'parcela 10/12 em fev/27');
  approx(res.fev_t2, 0, 'parcela 12/12 já quitada em fev/27');
  approx(res.abr_t1, 307.94, 'parcela 12/12 em abr/27');
  approx(res.mai_t1, 0, 'quitada em mai/27');
  approx(res.jan_cartao_total, 500 + 307.94 + 154.16, 'total cartão jan/27 soma ativo + encerrado');
});

test('5. Substituir fatura isola apenas o cartão alvo sem apagar lançamentos do outro cartão', () => {
  const { ctx } = createAppContext();
  const buf = makeWorkbookBuffer([
    ['Fechada - Dezembro/2026'],
    ['Cartão', 'Vencimento', 'Valor'],
    ['Personnalite The Essential Mastercard - final 7283', '05/12/2026', 'R$ 200,00'],
    [],
    ['Data', 'Lançamento', 'Valor'],
    ['15/11/2026', 'Nova Compra Dezembro', 200.0]
  ]);
  ctx.__buf = buf;
  const res = vm.runInContext(`
    S = mig({
      cards: [
        { id: '7283', nome: 'Personnalite 7283', final: '7283', status: 'ativo', pagoPor: 'Cristian' },
        { id: '4798', nome: 'Azul 4798', final: '4798', status: 'encerrado', pagoPor: 'Cristian' }
      ],
      tx: [
        { id: 1, data: '2026-11-01', desc: 'Compra Antiga 7283', valor: 999, tipo: 'variavel', cat: 'Outros', quem: 'Cristian', fatura: '2026-12', ativo: true, rev: false, cardId: '7283' },
        { id: 2, data: '2026-11-08', desc: 'Parcela Azul 4798', valor: 307.94, tipo: 'parcelada', cat: 'Viagens', quem: 'Conjunto', fatura: '2026-12', cur: 8, tot: 12, ativo: true, rev: false, cardId: '4798' }
      ],
      off: [],
      settings: { base: '2026-12' }
    });
    IMP = parseFaturaBuffer(__buf, 'fatura-fechada-final_7283-dezembro2026.xlsx');
    markDups(IMP);
    confirmImport('replace');
    ({
      totalTx: S.tx.length,
      has4798: S.tx.some(x => x.cardId === '4798' && x.desc === 'Parcela Azul 4798'),
      hasOld7283: S.tx.some(x => x.desc === 'Compra Antiga 7283'),
      hasNew7283: S.tx.some(x => x.cardId === '7283' && x.desc === 'Nova Compra Dezembro')
    })
  `, ctx);

  assert.equal(res.totalTx, 2);
  assert.equal(res.has4798, true, 'cartão encerrado 4798 não pode ser apagado');
  assert.equal(res.hasOld7283, false, 'item antigo do 7283 deve ser substituído');
  assert.equal(res.hasNew7283, true, 'novo item do 7283 deve existir');
});

// ---------------------------------------------------------------------------
// 3. Acerto do Casal com Descontos (SulAmérica, Unimed, Carro, Contas Casa)
// ---------------------------------------------------------------------------
test('6. Acerto do casal calcula Cartão + Carro + Casa − Desconto SulAmérica, e ignora Unimed no Pix mantendo no custo do Pedro', () => {
  const { ctx } = createAppContext();
  const res = vm.runInContext(`
    S = mig({
      cards: [{ id: '7283', nome: 'Personnalite 7283', final: '7283', status: 'ativo', pagoPor: 'Cristian' }],
      tx: [
        { id: 1, data: '2026-11-10', desc: 'Compra Pedro', valor: 1000, tipo: 'fixa', cat: 'Outros', quem: 'Pedro', fatura: '2026-12', ativo: true, rev: false, cardId: '7283' },
        { id: 2, data: '2026-11-12', desc: 'Mercado Conjunto', valor: 2000, tipo: 'fixa', cat: 'Mercado', quem: 'Conjunto', fatura: '2026-12', ativo: true, rev: false, cardId: '7283' }
      ],
      off: [
        { id: 101, nome: 'Parcela Carro', quem: 'Conjunto', pagoPor: 'Cristian', kind: 'despesa', valor: 2378.59, venc: 10, inicio: '2025-06', fim: '2029-05', np: 48, cat: 'Transporte', freq: 'mensal' },
        { id: 102, nome: 'SulAmérica (desconto folha Pedro)', quem: 'Cristian', pagoPor: 'Pedro', kind: 'despesa', valor: 650.00, venc: 30, inicio: '2026-01', fim: null, cat: 'Saúde', freq: 'mensal' },
        { id: 103, nome: 'Unimed Pedro', quem: 'Pedro', pagoPor: 'Pedro', kind: 'despesa', valor: 420.00, venc: 15, inicio: '2026-01', fim: null, cat: 'Saúde', freq: 'mensal' },
        { id: 104, nome: 'Aluguel Casa Nova', quem: 'Conjunto', pagoPor: 'Cristian', kind: 'despesa', valor: 3000.00, venc: 5, inicio: '2027-01', fim: null, cat: 'Moradia', freq: 'mensal' }
      ],
      settings: { base: '2026-12', horizon: 12 }
    });
    const dez = monthLiveTotals('2026-12');
    const jan = monthLiveTotals('2027-01');
    const waDez = buildWhatsAppAcerto('2026-12', {
      acerto: dez.acerto,
      payP: dez.payP,
      cardItems: dez.rawItems,
      offDesp: dez.offDespCalc.map(o => ({ ...o, valor: offV(o, '2026-12') }))
    });
    ({ dez, jan, waDez })
  `, ctx);

  // Dez/26: Cartão Pedro = 1000 + 2000*0.5 = 2000
  // Carro (pagoPor Cristian, Conjunto) -> Pedro deve 2378.59 / 2 = 1189.295 -> 1189.30
  // SulAmérica (pagoPor Pedro, quem Cristian) -> desconto de 650.00
  // Unimed (pagoPor Pedro, quem Pedro) -> 0 no Pix, offDiretoPedro = 420, e entra no offsP (420)
  // Líquido Dez = 2000 + 1189.295 - 650 = 2539.30
  approx(res.dez.acerto.cardPedro, 2000, 'dez cardPedro');
  approx(res.dez.acerto.offPedroDeve, 1189.30, 'dez carro 50%');
  approx(res.dez.acerto.descontos, 650, 'dez desconto SulAmérica');
  approx(res.dez.acerto.liquido, 2539.30, 'dez Pix líquido');
  approx(res.dez.acerto.offDiretoPedro, 420, 'Unimed pago direto por Pedro');
  approx(res.dez.offsP, 1189.295 + 420, 'custo real Pedro fora do cartão inclui Unimed');
  assert.ok(res.waDez.includes('Descontos') && res.waDez.includes('SulAmérica'), 'WhatsApp deve discriminar desconto SulAmérica');

  // Jan/27: adiciona 50% do Aluguel Casa Nova (+1500)
  approx(res.jan.acerto.liquido, 2539.30 + 1500, 'jan Pix líquido com aluguel 50%');
});

test('7. Direção reversa do acerto quando Cristian deve ao Pedro', () => {
  const { ctx } = createAppContext();
  const res = vm.runInContext(`
    S = mig({
      cards: [{ id: '7283', nome: 'Card', final: '7283', status: 'ativo', pagoPor: 'Cristian' }],
      tx: [{ id: 1, data: '2026-11-10', desc: 'Lanche', valor: 100, tipo: 'variavel', cat: 'Alimentação', quem: 'Pedro', fatura: '2026-12', ativo: true, rev: false, cardId: '7283' }],
      off: [{ id: 2, nome: 'Plano Saúde Cristian', quem: 'Cristian', pagoPor: 'Pedro', kind: 'despesa', valor: 700, venc: 10, inicio: '2026-01', fim: null, cat: 'Saúde', freq: 'mensal' }],
      settings: { base: '2026-12' }
    });
    const mt = monthLiveTotals('2026-12');
    const wa = buildWhatsAppAcerto('2026-12', { acerto: mt.acerto, payP: mt.payP, cardItems: mt.rawItems, offDesp: [] });
    ({ ac: mt.acerto, wa })
  `, ctx);

  approx(res.ac.liquido, -600, 'líquido negativo (Cristian transfere 600)');
  assert.ok(res.wa.includes('Cristian → Pedro'), 'WhatsApp deve inverter direção para Cristian → Pedro');
});

// ---------------------------------------------------------------------------
// 4. Contas marcadas como "💳 No cartão" — zero dupla contagem em todos os cálculos
// ---------------------------------------------------------------------------
test('8. Despesas com pagoPor="Cartao" (Seguro, Internet, PUC) produzem ZERO dupla contagem em todo o motor financeiro', () => {
  const { ctx } = createAppContext();
  const res = vm.runInContext(`
    const baseData = {
      cards: [{ id: '7283', nome: 'Personnalite 7283', final: '7283', status: 'ativo', pagoPor: 'Cristian' }],
      tx: [
        { id: 1, data: '2026-11-05', desc: 'Seguro Carro', valor: 350, tipo: 'fixa', cat: 'Transporte', quem: 'Conjunto', fatura: '2026-12', ativo: true, rev: false, cardId: '7283' },
        { id: 2, data: '2026-11-06', desc: 'Internet Vivo', valor: 150, tipo: 'fixa', cat: 'Moradia', quem: 'Conjunto', fatura: '2026-12', ativo: true, rev: false, cardId: '7283' },
        { id: 3, data: '2026-11-07', desc: 'PUC Mensalidade', valor: 1200, tipo: 'fixa', cat: 'Educação', quem: 'Cristian', fatura: '2026-12', ativo: true, rev: false, cardId: '7283' }
      ],
      off: [
        { id: 10, nome: 'Salário Cristian', quem: 'Cristian', kind: 'receita', valor: 10000, vencTipo: '5_util', inicio: '2026-01', fim: null, cat: 'Renda', freq: 'mensal' },
        { id: 11, nome: 'Aluguel', quem: 'Conjunto', pagoPor: 'Cristian', kind: 'despesa', valor: 2000, venc: 5, inicio: '2026-01', fim: null, cat: 'Moradia', freq: 'mensal' }
      ],
      settings: { base: '2026-12', horizon: 6, flowEnd: '2027-06' }
    };

    const snapshot = () => {
      const m = compute(6);
      const mt = monthLiveTotals('2026-12');
      const fl = flow(false);
      const ser = series();
      const ir = irpfYearData(2026);
      const he = irpfHealthEdu(2026, false);
      const yc = yearCategoryStats(2026);
      return {
        offDesp: m[0].fora,
        cart: m[0].cartao,
        pix: mt.acerto.liquido,
        flowDesp: fl[0].desp,
        serDesp: ser[0].desp,
        irTot: ir.tot.pedroDev,
        eduTot: he.eduC,
        catEdu: yc.cats['Educação'] || 0,
        catTransp: yc.cats['Transporte'] || 0
      };
    };

    S = mig(JSON.parse(JSON.stringify(baseData)));
    const withoutCardOff = snapshot();

    const withCardOffData = JSON.parse(JSON.stringify(baseData));
    withCardOffData.off.push(
      { id: 20, nome: 'Seguro do Carro', quem: 'Conjunto', pagoPor: 'Cartao', kind: 'despesa', valor: 350, venc: 10, inicio: '2026-01', fim: null, cat: 'Transporte', freq: 'mensal' },
      { id: 21, nome: 'Internet Fibra', quem: 'Conjunto', pagoPor: 'Cartao', kind: 'despesa', valor: 150, venc: 12, inicio: '2026-01', fim: null, cat: 'Moradia', freq: 'mensal' },
      { id: 22, nome: 'Mensalidade PUC', quem: 'Cristian', pagoPor: 'Cartao', kind: 'despesa', valor: 1200, venc: 8, inicio: '2026-01', fim: null, cat: 'Educação', freq: 'mensal' }
    );
    S = mig(withCardOffData);
    const withCardOff = snapshot();
    const dueCard = dueStatus(S.off.find(x => x.id === 20), '2026-12');
    const flags = {
      isOnCard: isOffOnCard(S.off.find(x => x.id === 20)),
      counts: offCounts(S.off.find(x => x.id === 20))
    };
    ({ withoutCardOff, withCardOff, dueCard, flags })
  `, ctx);

  assert.equal(res.flags.isOnCard, true);
  assert.equal(res.flags.counts, false);
  assert.equal(res.dueCard, null, 'item pago no cartão não gera alerta de vencimento duplicado');
  assert.deepEqual(res.withCardOff, res.withoutCardOff, 'nenhum total pode mudar quando itens pagoPor="Cartao" são cadastrados');
});

// ---------------------------------------------------------------------------
// 5. Regras de Dias Úteis & Datas de Salário / Vencimento
// ---------------------------------------------------------------------------
test('9. Calendário bancário brasileiro calcula 5º dia útil, último dia e último dia útil corretamente', () => {
  const { ctx } = createAppContext();
  const res = vm.runInContext(`
    ({
      u5_dez26: effectiveDay({ vencTipo: '5_util' }, '2026-12'),
      u5_jan27: effectiveDay({ vencTipo: '5_util' }, '2027-01'),
      u5_fev27: effectiveDay({ vencTipo: '5_util' }, '2027-02'),
      u5_mai27: effectiveDay({ vencTipo: '5_util' }, '2027-05'),
      ult_dez26: effectiveDay({ vencTipo: 'ultimo_dia' }, '2026-12'),
      ult_fev27: effectiveDay({ vencTipo: 'ultimo_dia' }, '2027-02'),
      ult_fev28: effectiveDay({ vencTipo: 'ultimo_dia' }, '2028-02'),
      ult_abr27: effectiveDay({ vencTipo: 'ultimo_dia' }, '2027-04'),
      ultUtil_jan27: effectiveDay({ vencTipo: 'ultimo_util' }, '2027-01'),
      fixo_31_fev27: effectiveDay({ vencTipo: 'fixo', venc: 31 }, '2027-02'),
      lbl_5u: vencLabel({ vencTipo: '5_util' }, '2027-01'),
      lbl_ult: vencLabel({ vencTipo: 'ultimo_dia' }, '2027-02')
    })
  `, ctx);

  assert.equal(res.u5_dez26, 7, 'dez/26: 1(ter),2,3,4,7(seg) -> dia 7');
  assert.equal(res.u5_jan27, 8, 'jan/27 (01/01 feriado): 4,5,6,7,8 -> dia 8');
  assert.equal(res.u5_fev27, 5, 'fev/27: 1(seg),2,3,4,5(sex) -> dia 5');
  assert.equal(res.u5_mai27, 7, 'mai/27 (01/05 sábado): 3,4,5,6,7 -> dia 7');
  assert.equal(res.ult_dez26, 31);
  assert.equal(res.ult_fev27, 28);
  assert.equal(res.ult_fev28, 29, 'ano bissexto 2028');
  assert.equal(res.ult_abr27, 30);
  assert.equal(res.ultUtil_jan27, 29, 'jan/27: 31 dom, 30 sab -> 29 sex');
  assert.equal(res.fixo_31_fev27, 28, 'dia fixo 31 em fev ajusta para 28');
  assert.equal(res.lbl_5u, '5º útil (dia 8)');
  assert.equal(res.lbl_ult, 'Últ. dia (28)');
});

// ---------------------------------------------------------------------------
// 6. Financiamentos / Parcelas do Carro (loanStats + antecipação)
// ---------------------------------------------------------------------------
test('10. Painel de Financiamento do Carro calcula pagas, faltam, saldo restante e antecipação de parcela', () => {
  const { ctx } = createAppContext();
  const res = vm.runInContext(`
    S = mig({
      cards: [],
      tx: [],
      off: [
        { id: 500, nome: 'Financiamento Carro', quem: 'Conjunto', pagoPor: 'Cristian', kind: 'despesa', valor: 2378.59, venc: 10, inicio: '2025-07', fim: '2029-06', np: 48, cat: 'Transporte', freq: 'mensal' }
      ],
      paid: {},
      settings: { base: '2026-12' }
    });
    const stBefore = loanStats(S.off[0], '2026-12');
    S.paid['2026-12'] = { 500: true };
    const stPaid = loanStats(S.off[0], '2026-12');
    act({ dataset: { act: 'loan-antecipar', id: '500' }, closest: () => null });
    const stAnt = loanStats(S.off[0], '2026-12');
    ({ stBefore, stPaid, stAnt, fimAfter: S.off[0].fim })
  `, ctx);

  assert.equal(res.stBefore.total, 48);
  assert.equal(res.stBefore.pagas, 17);
  assert.equal(res.stBefore.faltam, 31);
  assert.equal(res.stBefore.curPaid, false);
  assert.equal(res.stPaid.pagas, 18);
  assert.equal(res.stPaid.faltam, 30);
  assert.equal(res.stPaid.curPaid, true);
  approx(res.stPaid.restVal, 30 * 2378.59, 'saldo restante após pagar 18ª');
  assert.equal(res.fimAfter, '2029-05', 'antecipar 1 parcela puxa fim de 2029-06 para 2029-05');
  assert.equal(res.stAnt.faltam, 29, 'faltam cai de 30 para 29');
});

// ---------------------------------------------------------------------------
// 7. Smoke test completo das 14 abas + Guia Rápido + reset-welcome
// ---------------------------------------------------------------------------
test('11. Todas as 14 abas, o Guia Rápido e reset-welcome renderizam sem erros com elementos-chave presentes', () => {
  const { ctx, elements } = createAppContext();
  const outputs = vm.runInContext(`
    S = mig({
      cards: [
        { id: '7283', nome: 'Personnalite The Essential', final: '7283', status: 'ativo', pagoPor: 'Cristian' },
        { id: '4798', nome: 'Azul Itau Platinum', final: '4798', status: 'encerrado', pagoPor: 'Cristian' }
      ],
      tx: [
        { id: 1, data: '2026-11-10', desc: 'Mercado', valor: 1500, tipo: 'variavel', cat: 'Mercado', quem: 'Conjunto', fatura: '2026-12', ativo: true, rev: false, cardId: '7283' },
        { id: 2, data: '2026-11-12', desc: 'Azul Viagem', valor: 307.94, tipo: 'parcelada', cat: 'Viagens', quem: 'Conjunto', fatura: '2026-12', cur: 8, tot: 12, ativo: true, rev: false, cardId: '4798' }
      ],
      off: [
        { id: 10, nome: 'Salário Cristian', quem: 'Cristian', kind: 'receita', valor: 12000, vencTipo: '5_util', inicio: '2026-01', fim: null, cat: 'Renda', freq: 'mensal' },
        { id: 11, nome: 'Salário Pedro', quem: 'Pedro', kind: 'receita', valor: 9000, vencTipo: 'ultimo_dia', inicio: '2026-01', fim: null, cat: 'Renda', freq: 'mensal' },
        { id: 12, nome: 'Financiamento Carro', quem: 'Conjunto', pagoPor: 'Cristian', kind: 'despesa', valor: 2378.59, venc: 10, inicio: '2025-07', fim: '2029-06', np: 48, cat: 'Transporte', freq: 'mensal' },
        { id: 13, nome: 'SulAmérica', quem: 'Cristian', pagoPor: 'Pedro', kind: 'despesa', valor: 650, venc: 30, inicio: '2026-01', fim: null, cat: 'Saúde', freq: 'mensal' },
        { id: 14, nome: 'Seguro do Carro', quem: 'Conjunto', pagoPor: 'Cartao', kind: 'despesa', valor: 350, venc: 10, inicio: '2026-01', fim: null, cat: 'Transporte', freq: 'mensal' }
      ],
      settings: { base: '2026-12', horizon: 12, flowEnd: '2027-12' }
    });
    const tabs = ['mes', 'cartao', 'fora', 'imp', 'geral', 'fluxo', 'projetos', 'metas', 'lanc', 'hist', 'planos', 'cen', 'irpf', 'prem'];
    const out = {};
    for (const t of tabs) {
      tab = t;
      render();
      out[t] = document.getElementById('main').innerHTML;
    }
    openGuideModal();
    out.__guide = document.getElementById('qmodal').innerHTML;
    act({ dataset: { act: 'reset-welcome' }, closest: () => null });
    out.__resetTab = tab;
    out.__resetHasBanner = document.getElementById('main').innerHTML.includes('welcome-banner');
    out
  `, ctx);

  for (const t of ['mes', 'cartao', 'fora', 'imp', 'geral', 'fluxo', 'projetos', 'metas', 'lanc', 'hist', 'planos', 'cen', 'irpf', 'prem']) {
    assert.ok(outputs[t] && outputs[t].length > 100, `aba "${t}" deve renderizar conteúdo`);
  }
  assert.ok(outputs.mes.includes('hero-acerto'), 'aba mes deve renderizar hero-acerto');
  assert.ok(outputs.mes.includes('loan-strip'), 'aba mes deve renderizar loan-strip do financiamento');
  assert.ok(outputs.cartao.includes('iron-card') && outputs.cartao.includes('iron-card closed'), 'aba cartao deve renderizar Iron Cards ativo e encerrado');
  assert.ok(outputs.fora.includes('loan-card') && outputs.fora.includes('icons.svg#credit-card') && outputs.fora.includes('Cartão'), 'aba fora deve renderizar loan-card e badge Cartão com ícone Lucide');
  assert.ok(outputs.geral.includes('horizon-grid'), 'aba geral deve renderizar horizon-grid (Curto/Médio/Longo Prazo)');
  assert.ok(outputs.__guide.includes('No cartão') && outputs.__guide.includes('5º dia útil'), 'guia modal atualizado');
  assert.equal(outputs.__resetTab, 'mes', 'reset-welcome deve navegar para aba mes');
  assert.equal(outputs.__resetHasBanner, true, 'reset-welcome deve reexibir welcome-banner');
  assert.ok(elements.get('mob-bar').innerHTML.length > 0, 'barra mobile atualizada');
});

test('12. Importador JSON de contrato de financiamento + Tabela PRICE + Seguro Prestamista + Simulador com taxa real', () => {
  const { ctx } = createAppContext();
  const sampleJson = `\`\`\`json
  {
    "contrato": {
      "credor": "Banco Exemplo S.A.",
      "numero_operacao": "111111",
      "numero_contrato_credito": "222222",
      "data_contratacao": "2025-12-20",
      "forma_pagamento": "Debito Automatico",
      "conta_debito": { "banco": "001", "agencia": "0001", "conta": "12345-6" }
    },
    "veiculo": {
      "marca": "MarcaX",
      "modelo": "SUV 1.6 CVT",
      "ano_fabricacao": 2020,
      "ano_modelo": 2021,
      "cor": "Preta",
      "combustivel": "Flex",
      "placa": "ABC1D23",
      "fornecedor": "Loja Exemplo Ltda"
    },
    "valores": {
      "valor_veiculo_vista": 80000.00,
      "valor_entrada": 10000.00,
      "valor_liquido_liberado": 70000.00,
      "seguro_protecao_financeira": 4800.00,
      "registro_contrato_detran": 250.00,
      "tarifa_avaliacao_bens": 700.00,
      "iof_total": 2400.00,
      "valor_total_financiado": 78150.00
    },
    "financiamento": {
      "sistema_amortizacao": "PRICE",
      "numero_parcelas": 48,
      "valor_parcela": 2350.00,
      "dia_vencimento": 26,
      "data_primeira_parcela": "2026-01-26",
      "data_ultima_parcela": "2029-12-26",
      "taxa_juros": { "diaria_percent": 0.0525, "mensal_percent": 1.59, "anual_percent": 20.84 },
      "cet": { "mensal_percent": 2.11, "anual_percent": 28.95 },
      "regras": { "amortizacao_antecipada": "Desconto proporcional dos juros à taxa contratada (1.59% a.m.)" }
    },
    "seguro_prestamista": {
      "seguradora": "Seguradora Exemplo S.A.",
      "certificado": "CERT-001",
      "apolice_coletiva": "AP-001",
      "premio_total": 4800.00,
      "restituicao_quitacao_antecipada": true,
      "assistencia_24h_telefone": "08001234567",
      "coberturas": [
        { "tipo": "Morte", "limite": 70000.00, "premio": 4000.00, "carencia_dias": 90 }
      ]
    }
  }
  \`\`\`[cite: 1, 2]`;
  ctx.__rawJson = sampleJson;
  const res = vm.runInContext(`
    const parsed = parseLoanContractJson(__rawJson);
    S = mig({
      cards: [],
      tx: [],
      off: [
        { id: 700, quem: 'Conjunto', pagoPor: 'Cristian', kind: 'despesa', freq: 'mensal', ...parsed.patch, contrato: parsed.contrato }
      ],
      paid: { '2026-12': { 700: true } },
      settings: { base: '2026-12', horizon: 12 }
    });
    const st = loanStats(S.off[0], '2026-12');
    tab = 'fora';
    render();
    const htmlFora = document.getElementById('main').innerHTML;
    act({ dataset: { act: 'loan-amort', id: '700' }, closest: () => null });
    const amortAfter = structuredClone(S.extras.amort);
    ({ parsed, st, htmlFora, amortAfter })
  `, ctx);

  assert.equal(res.parsed.patch.nome, 'MarcaX SUV 1.6 CVT (Financiamento)');
  assert.equal(res.parsed.patch.np, 48);
  assert.equal(res.parsed.patch.venc, 26);
  assert.equal(res.parsed.patch.inicio, '2026-01');
  assert.equal(res.parsed.patch.fim, '2029-12');
  assert.equal(res.st.pagas, 12, 'jan..dez/2026 com dez paga = 12 pagas');
  assert.equal(res.st.faltam, 36, '36 parcelas restantes');
  assert.equal(res.st.hasRate, true);
  assert.equal(res.st.taxaMensal, 1.59);
  // VP de 36 parcelas de 2350 a 1.59% a.m.
  const expectedPV = 2350 * (1 - Math.pow(1.0159, -36)) / 0.0159;
  approx(res.st.pvHoje, expectedPV, 'Valor presente (quitação hoje)');
  approx(res.st.jurosRestantes, 36 * 2350 - expectedPV, 'economia de juros na quitação');
  approx(res.st.restituicaoSeguro, 4800 * (36 / 48), 'restituição proporcional 36/48 do seguro prestamista');
  approx(res.st.quitacaoLiquida, expectedPV - 3600, 'quitação líquida após restituição do seguro');
  const expectedLast = 2350 / Math.pow(1.0159, 36);
  approx(res.st.custoAnteciparUltima, expectedLast, 'custo de antecipar a 48ª parcela hoje');
  assert.ok(res.st.econAnteciparPct >= 40 && res.st.econAnteciparPct <= 46, 'desconto da última parcela ~43%');
  assert.equal(res.amortAfter.jurosMes, 1.59, 'Simulador deve carregar taxa real de 1,59% a.m.');
  assert.equal(res.amortAfter.meses, 36);
  approx(res.amortAfter.saldo, Math.round(expectedPV), 'Simulador deve carregar saldo VP real', 1);
  assert.ok(res.htmlFora.includes('loan-opp') && res.htmlFora.includes('Ficha completa do contrato'), 'rFora deve renderizar faixa de oportunidade e ficha do contrato');
});

test('13. Acordo do Casal (tabela colada + parcelas solo set/nov/dez/jan, out 50/50, volta 50/50 em fev/27) e ordem das seções em Contas & Fixas', () => {
  const { ctx } = createAppContext();
  const tsv = [
    'Entrada\tR$ 6.000,00\tCristian\t\tQuem pagou?\tSUM de Valor',
    'Despachante\tR$ 600,00\tCristian\t\tCristian\tR$ 8.000,00',
    'Manutenção A\tR$ 1.400,00\tCristian\t\tPedro\tR$ 2.000,00',
    'Manutenção B\tR$ 1.200,00\tPedro\t\tTotal geral\tR$ 10.000,00',
    'Manutenção C\tR$ 800,00\tPedro\t\tTotal para Cada\tR$ 5.000,00',
    '\t\t\t\tSaldo Devedor\tR$ 3.000,00'
  ].join('\n');
  ctx.__tsv = tsv;
  const res = vm.runInContext(`
    const itens = parseAcordoText(__tsv);
    const meses = [
      { ym: '2026-09', quem: 'Pedro', nota: '1ª solo' },
      { ym: '2026-10', quem: 'Conjunto', nota: '50/50 (comp. jan/27)' },
      { ym: '2026-11', quem: 'Pedro', nota: '2ª solo' },
      { ym: '2026-12', quem: 'Pedro', nota: '3ª solo' },
      { ym: '2027-01', quem: 'Pedro', nota: '4ª e última solo' }
    ];
    const quemMes = Object.fromEntries(meses.map(m => [m.ym, m.quem]));
    S = mig({
      cards: [],
      tx: [],
      off: [
        {
          id: 800, nome: 'Financiamento Carro', quem: 'Conjunto', pagoPor: 'Cristian',
          kind: 'despesa', valor: 2378.59, venc: 26, inicio: '2026-01', fim: '2029-12',
          np: 48, cat: 'Transporte', freq: 'mensal', quemMes,
          acordo: { titulo: 'Acordo Carro', pagadorSolo: 'Pedro', obs: '4 parcelas solo', itens, meses }
        }
      ],
      settings: { base: '2026-12', horizon: 6 }
    });
    const stAc = acordoStats(S.off[0], '2026-12');
    const out26 = monthLiveTotals('2026-10').acerto.offPedroDeve;
    const dez26 = monthLiveTotals('2026-12').acerto.offPedroDeve;
    const jan27 = monthLiveTotals('2027-01').acerto.offPedroDeve;
    const fev27 = monthLiveTotals('2027-02').acerto.offPedroDeve;
    const fl = flow(false);
    tab = 'fora';
    render();
    const htmlFora = document.getElementById('main').innerHTML;
    ({ itensLen: itens.length, stAc, out26, dez26, jan27, fev27, flDezP: fl[0].offP.Pedro, flFevP: fl[2].offP.Pedro, htmlFora })
  `, ctx);

  assert.equal(res.itensLen, 5, 'deve ler 5 itens e ignorar colunas de resumo à direita');
  approx(res.stAc.sumC, 8000, 'soma Cristian');
  approx(res.stAc.sumP, 2000, 'soma Pedro');
  approx(res.stAc.saldoIni, 3000, 'saldo inicial devido por Pedro');
  assert.equal(res.stAc.soloTotal, 4, '4 parcelas solo no cronograma');
  assert.equal(res.stAc.voltaNormalYm, '2027-02', 'volta a 50/50 em fev/27');
  approx(res.out26, 2378.59 / 2, 'out/26 fica 50/50');
  approx(res.dez26, 2378.59, 'dez/26 cobra 100% Pedro no acerto');
  approx(res.jan27, 2378.59, 'jan/27 cobra 100% Pedro no acerto');
  approx(res.fev27, 2378.59 / 2, 'fev/27 volta automaticamente a 50/50');
  approx(res.flDezP, 2378.59, 'fluxo dez/26 reflete 100% Pedro');
  approx(res.flFevP, 2378.59 / 2, 'fluxo fev/27 reflete 50% Pedro');
  // Ordem das seções em Contas & Fixas: Contas Fixas ANTES de Financiamentos
  const idxFixas = res.htmlFora.indexOf('Contas Fixas &amp; Compromissos');
  const idxFin = res.htmlFora.indexOf('Acompanhamento de Financiamentos');
  assert.ok(idxFixas > 0 && idxFin > idxFixas, 'Financiamentos deve aparecer DEPOIS de Contas Fixas & Compromissos');
  assert.ok(res.htmlFora.includes('acordo-chips') && res.htmlFora.includes('fev/27'), 'card deve exibir linha do tempo do acordo');
});

test('14. Simulador de Amortização oculta FGTS para veículo e simula adiantar N parcelas (estilo app de banco)', () => {
  const { ctx } = createAppContext();
  const res = vm.runInContext(`
    S = mig({
      cards: [],
      tx: [],
      off: [
        {
          id: 900, nome: 'Financiamento Carro', quem: 'Conjunto', pagoPor: 'Cristian',
          kind: 'despesa', valor: 2378.59, venc: 26, inicio: '2026-01', fim: '2029-12',
          np: 48, cat: 'Transporte', freq: 'mensal',
          contrato: { taxaMensal: 1.59, seguroPrestamista: 4728.05, restituicaoQuitacao: true, sistema: 'PRICE' }
        },
        {
          id: 901, nome: 'Financiamento Imóvel', quem: 'Conjunto', pagoPor: 'Cristian',
          kind: 'despesa', valor: 3500, venc: 10, inicio: '2026-01', fim: '2045-12',
          np: 240, cat: 'Moradia', freq: 'mensal'
        }
      ],
      paid: { '2026-12': { 900: true } },
      settings: { base: '2026-12', horizon: 12, fgts: { Cristian: { ini: 50000, dep: 500 }, Pedro: { ini: 30000, dep: 400 } } }
    });
    // Abre simulador a partir do carro
    act({ dataset: { act: 'loan-amort', id: '900' }, closest: () => null });
    const htmlCarParc = document.getElementById('main').innerHTML;
    // Simula adiantar 6 parcelas (últimas)
    act({ dataset: { act: 'amort-qtd', qtd: '6' }, closest: () => null });
    const ps6 = amortParcSim(S.extras.amort, S.off[0]);
    // Simula quitar tudo (36 parcelas)
    act({ dataset: { act: 'amort-qtd', qtd: '36' }, closest: () => null });
    const psAll = amortParcSim(S.extras.amort, S.off[0]);
    // Muda para modo valor no carro: ainda NÃO deve mostrar botão FGTS
    act({ dataset: { act: 'amort-tipo', tipo: 'valor' }, closest: () => null });
    const htmlCarVal = document.getElementById('main').innerHTML;
    // Muda para imóvel no modo valor: DEVE mostrar botão FGTS
    S.extras.amort.offId = '901';
    S.extras.amort.nome = 'Financiamento Imóvel';
    render();
    const htmlImovelVal = document.getElementById('main').innerHTML;
    ({ htmlCarParc, htmlCarVal, htmlImovelVal, ps6, psAll })
  `, ctx);

  assert.equal(res.htmlCarParc.includes('amort-use-fgts'), false, 'carro (modo parcelas) não pode exibir botão FGTS');
  assert.equal(res.htmlCarVal.includes('amort-use-fgts'), false, 'carro (modo valor) não pode exibir botão FGTS');
  assert.equal(res.htmlCarVal.includes('FGTS é exclusivo para financiamento imobiliário'), true, 'carro deve exibir aviso de FGTS exclusivo para imóvel');
  assert.equal(res.htmlImovelVal.includes('amort-use-fgts'), true, 'imóvel deve continuar exibindo botão FGTS');
  assert.equal(res.ps6.qtd, 6);
  assert.equal(res.ps6.rows.length, 6);
  assert.equal(res.ps6.rows[0].numParc, 48, 'primeira parcela adiantada é a 48ª');
  assert.equal(res.ps6.rows[5].numParc, 43, 'sexta parcela adiantada é a 43ª');
  assert.equal(res.ps6.restamApos, 30, 'de 36 restantes cai para 30');
  assert.equal(res.ps6.novoFimYm, '2029-06', 'término recua 6 meses (dez/29 -> jun/29)');
  assert.ok(res.ps6.custoHoje < res.ps6.nominal && res.ps6.descontoPct >= 38, '6 últimas parcelas têm desconto relevante de juros');
  assert.equal(res.psAll.isQuitacaoTotal, true);
  approx(res.psAll.restituicaoSeguro, 4728.05 * (36 / 48), 'quitação total inclui restituição proporcional do seguro prestamista');
  assert.ok(res.htmlCarParc.includes('48ª parcela') && res.htmlCarParc.includes('Quitar tudo'), 'interface exibe tabela de parcelas e atalhos rápidos');
});

test('15. Referência por data de pagamento/vencimento: compras de novembro pagas em 07/12 entram sempre em dez/26', () => {
  const { ctx } = createAppContext();
  // Planilha SEM título "Fechada - Dezembro/2026" (e apenas compras de novembro), mas com Vencimento 07/12/2026
  const buf = makeWorkbookBuffer([
    ['Cartão', 'Vencimento', 'Valor'],
    ['Cartao Principal - final 7283', '07/12/2026', 'R$ 1.500,00'],
    [],
    ['Data', 'Lançamento', 'Valor'],
    ['05/11/2026', 'Mercado Novembro', 900.0],
    ['30/11/2026', 'Farmácia Fim de Novembro', 600.0]
  ]);
  ctx.__buf = buf;
  const res = vm.runInContext(`
    const imp = parseFaturaBuffer(__buf, 'fatura-sem-titulo.xlsx');
    S = mig({
      cards: [],
      tx: [],
      off: [
        { id: 1, nome: 'Salário Cristian', quem: 'Cristian', kind: 'receita', valor: 10000, vencTipo: '5_util', inicio: '2026-01', fim: null, cat: 'Renda', freq: 'mensal' },
        { id: 2, nome: 'Parcela Carro', quem: 'Conjunto', pagoPor: 'Cristian', kind: 'despesa', valor: 2378.59, venc: 26, inicio: '2026-01', fim: '2029-12', np: 48, cat: 'Transporte', freq: 'mensal' }
      ],
      settings: { base: '2026-12', horizon: 6 }
    });
    IMP = imp;
    markDups(IMP);
    confirmImport('replace');
    S.tx.forEach(x => { x.rev = false; });
    const dez = monthLiveTotals('2026-12');
    const nov = monthLiveTotals('2026-11');
    tab = 'mes';
    render();
    const htmlMes = document.getElementById('main').innerHTML;
    ({ imp, card: S.cards[0], dezCard: dez.sp.Conjunto, dezOff: dez.offConj, novCard: nov.sp.Conjunto, htmlMes })
  `, ctx);

  assert.equal(res.imp.fatura, '2026-12', 'mês da fatura deve seguir o Vencimento (07/12/2026 -> 2026-12), não as datas de compra em nov');
  assert.equal(res.imp.vencimento, '2026-12-07');
  assert.equal(res.imp.vencDia, 7);
  assert.equal(res.card.vencDia, 7, 'vencDia salvo no cartão');
  approx(res.dezCard, 1500, 'compras de nov pagas em 07/12 somam no mês de pagamento dez/26');
  approx(res.dezOff, 2378.59, 'contas com vencimento até o fim de dez/26 somam junto em dez/26');
  approx(res.novCard, 0, 'não entra indevidamente em nov/26');
  assert.ok(res.htmlMes.includes('info-tip') && res.htmlMes.includes('data de pagamento/vencimento'), 'Resumo do Mês exibe tooltip discreto de data de pagamento');
});

test('16. Receita no último dia do mês anterior (salário do Pedro para pagar o mês seguinte) calcula data e ordena antes do dia 07', () => {
  const { ctx } = createAppContext();
  const res = vm.runInContext(`
    const salP = { nome: 'Salário Pedro', quem: 'Pedro', kind: 'receita', valor: 9000, vencTipo: 'ultimo_dia_ant', inicio: '2026-01', fim: null, cat: 'Renda', freq: 'mensal' };
    const salC = { nome: 'Salário Cristian', quem: 'Cristian', kind: 'receita', valor: 12000, vencTipo: '5_util', inicio: '2026-01', fim: null, cat: 'Renda', freq: 'mensal' };
    S = mig({ cards: [], tx: [], off: [salC, salP], settings: { base: '2026-12', horizon: 6 } });
    tab = 'mes';
    render();
    const htmlMes = document.getElementById('main').innerHTML;
    ({
      dez26: vencLabel(salP, '2026-12'),
      jan27: vencLabel(salP, '2027-01'),
      mar27: vencLabel(salP, '2027-03'),
      mar28: vencLabel(salP, '2028-03'),
      fev27_util: vencLabel({ vencTipo: 'ultimo_util_ant' }, '2027-02'),
      sortP: effectiveSortKey(salP, '2026-12'),
      sortC: effectiveSortKey(salC, '2026-12'),
      htmlMes
    })
  `, ctx);

  assert.equal(res.dez26, 'Últ. dia ant. (30/11)');
  assert.equal(res.jan27, 'Últ. dia ant. (31/12)');
  assert.equal(res.mar27, 'Últ. dia ant. (28/02)');
  assert.equal(res.mar28, 'Últ. dia ant. (29/02)', 'ano bissexto');
  assert.equal(res.fev27_util, 'Últ. útil ant. (29/01)');
  assert.ok(res.sortP < res.sortC, 'salário do Pedro (30/11) deve ordenar antes do 5º dia útil do Cristian (07/12)');
  assert.ok(res.htmlMes.includes('Últ. dia ant. (30/11)'), 'Resumo do Mês exibe 30/11 para o salário do Pedro em dez/26');
});

test('17. Design System Editorial v27 (Opção A Verde Abeto + Lucide sem emojis + Login Split-Screen + Card do Veículo)', () => {
  const { ctx } = createAppContext();
  const cssSrc = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const iconsSrc = fs.readFileSync(path.join(ROOT, 'icons.svg'), 'utf8');
  const screenCss = cssSrc.split('@media print')[0];
  assert.ok(screenCss.includes('#0E1524') && screenCss.includes('#1C2942'), 'contraste nítido entre fundo (#0E1524) e cartões (#1C2942) no dark mode');
  assert.ok(screenCss.includes('#F1F4F7') && screenCss.includes('#FDFEFF'), 'fundo claro neutro sem amarelado (#F1F4F7) e cartões elevados (#FDFEFF)');
  assert.ok(screenCss.includes('#1F6F5C') && screenCss.includes('#4FB89A'), 'destaque principal Verde Abeto / Esmeralda Profundo');
  assert.ok(screenCss.includes('#CE8A39'), 'Bronze mantido apenas como detalhe metálico');
  assert.ok(screenCss.includes('#F3F6FA'), 'texto principal off-white limpo #F3F6FA');
  assert.ok(screenCss.includes('backdrop-filter:blur(12px)'), 'glassmorphism sutil nos cards');
  assert.ok(screenCss.includes('tabular-nums'), 'alinhamento tabular-nums global');
  assert.ok(!/#000000|#ffffff/i.test(screenCss), 'sem preto puro (#000000) ou branco puro (#FFFFFF) na UI de tela');
  assert.ok(!/\p{Extended_Pictographic}/u.test(htmlSrc), 'index.html livre de emojis');
  assert.ok(!/\p{Extended_Pictographic}/u.test(APP_SRC), 'app.js livre de emojis');
  assert.ok(iconsSrc.includes('id="wallet"') && iconsSrc.includes('id="car"') && iconsSrc.includes('id="camera"'), 'sprite local Lucide icons.svg presente');

  const res = vm.runInContext(`
    S = mig({
      cards: [],
      tx: [],
      off: [
        { id: 901, nome: 'Financiamento Nissan Kicks', quem: 'Conjunto', pagoPor: 'Cristian', kind: 'despesa', valor: 2378.59, venc: 26, inicio: '2026-01', fim: '2029-12', np: 48, cat: 'Transporte', freq: 'mensal',
          contrato: { taxaMensal: 1.59, valorFinanciado: 79066.01, veiculo: 'Nissan Kicks SL 1.6', seguroPrestamista: { premioTotal: 4728.05, restituicaoQuitacaoAntecipada: true } } }
      ],
      paid: {},
      settings: { base: '2026-12', horizon: 12 },
      extras: { amort: { offId: '901', simTipo: 'parcelas', qtdParc: 1, ordemParc: 'ultimas', saldo: 67638, pmt: 2378.59, meses: 37, jurosMes: 1.59, aporteExtra: 0, modo: 'prazo' } }
    });
    tab = 'fora';
    render();
    const htmlFora = document.getElementById('main').innerHTML;
    tab = 'cen';
    cenMode = 'amort';
    render();
    const htmlParc = document.getElementById('main').innerHTML;
    act({ dataset: { act: 'amort-add-qtd', delta: '3' }, closest: () => null });
    const qtdAfterAdd = S.extras.amort.qtdParc;
    syncAmortLive('qtdParc', 6);
    const qtdAfterLive = S.extras.amort.qtdParc;
    act({ dataset: { act: 'amort-tipo', tipo: 'valor' }, closest: () => null });
    const htmlVal = document.getElementById('main').innerHTML;
    act({ dataset: { act: 'amort-add-val', delta: '1000' }, closest: () => null });
    const extraAfterAdd = S.extras.amort.aporteExtra;
    loginScreen('');
    const htmlLogin = document.getElementById('main').innerHTML;
    ({
      darkTheme: THEME_VARS.dark,
      htmlFora,
      htmlParc,
      htmlVal,
      htmlLogin,
      qtdAfterAdd,
      qtdAfterLive,
      extraAfterAdd
    })
  `, ctx);

  assert.equal(res.darkTheme['--bg'], '#0E1524');
  assert.equal(res.darkTheme['--accent'], '#4FB89A');
  assert.equal(res.darkTheme['--pos'], '#7FD1B0');
  assert.equal(res.darkTheme['--bronze'], '#CE8A39');
  assert.equal(res.darkTheme['--text'], '#F3F6FA');
  assert.ok(res.htmlFora.includes('loan-media') && res.htmlFora.includes('Foto do veículo'), 'Card do veículo exibe cabeçalho visual editorial e upload privado de foto');
  assert.ok(res.htmlLogin.includes('login-split') && res.htmlLogin.includes('login-cover-direct'), 'Tela de login usa layout split-screen com suporte a foto de capa');
  assert.ok(res.htmlParc.includes('amort-hero') && res.htmlParc.includes('Saldo Devedor Atual') && res.htmlParc.includes('Progresso da Quitação') && res.htmlParc.includes('Próxima Parcela'), 'Hero Card da amortização exibido');
  assert.ok(res.htmlParc.includes('lux-slider') && res.htmlParc.includes('+ 1 Parcela') && res.htmlParc.includes('+ 3 Parcelas'), 'slider e atalhos de parcelas presentes');
  assert.equal(res.qtdAfterAdd, 4, '+ 3 Parcelas incrementa de 1 para 4');
  assert.equal(res.qtdAfterLive, 6, 'syncAmortLive atualiza qtdParc em tempo real');
  assert.ok(res.htmlVal.includes('lux-slider') && res.htmlVal.includes('+ R$ 1.000') && res.htmlVal.includes('+ R$ 5.000'), 'slider e atalhos de valor presentes no modo valor');
  assert.equal(res.extraAfterAdd, 1000, '+ R$ 1.000 incrementa o aporte extra');
});

test('18. Comprometimento da Renda (% por gasto e categoria para Família, Cristian e Pedro) sem dupla contagem', () => {
  const { ctx } = createAppContext();
  const res = vm.runInContext(`
    S = mig({
      cards: [{ id: '7283', nome: 'Personnalite 7283', final: '7283', status: 'ativo', pagoPor: 'Cristian' }],
      tx: [
        { id: 1, data: '2026-11-05', desc: 'PUC Mensalidade', valor: 1200, tipo: 'fixa', cat: 'Educação', quem: 'Cristian', fatura: '2026-12', ativo: true, rev: false, cardId: '7283' },
        { id: 2, data: '2026-11-06', desc: 'Seguro Carro', valor: 350, tipo: 'fixa', cat: 'Transporte', quem: 'Conjunto', fatura: '2026-12', ativo: true, rev: false, cardId: '7283' }
      ],
      off: [
        { id: 10, nome: 'Salário Cristian', quem: 'Cristian', kind: 'receita', valor: 12000, vencTipo: '5_util', inicio: '2026-01', fim: null, cat: 'Renda', freq: 'mensal' },
        { id: 11, nome: 'Salário Pedro', quem: 'Pedro', kind: 'receita', valor: 8000, vencTipo: 'ultimo_dia', inicio: '2026-01', fim: null, cat: 'Renda', freq: 'mensal' },
        { id: 12, nome: 'Aluguel', quem: 'Conjunto', pagoPor: 'Cristian', kind: 'despesa', valor: 3000, venc: 5, inicio: '2026-01', fim: null, cat: 'Moradia', freq: 'mensal' },
        { id: 13, nome: 'Condomínio', quem: 'Conjunto', pagoPor: 'Cristian', kind: 'despesa', valor: 1000, venc: 10, inicio: '2026-01', fim: null, cat: 'Moradia', freq: 'mensal' },
        { id: 14, nome: 'Financiamento Carro', quem: 'Conjunto', pagoPor: 'Cristian', kind: 'despesa', valor: 2000, venc: 26, inicio: '2026-01', fim: '2029-12', np: 48, cat: 'Transporte', freq: 'mensal', quemMes: { '2026-12': 'Pedro' } },
        { id: 15, nome: 'Seguro do Carro', quem: 'Conjunto', pagoPor: 'Cartao', kind: 'despesa', valor: 350, venc: 10, inicio: '2026-01', fim: null, cat: 'Transporte', freq: 'mensal' }
      ],
      settings: { base: '2026-12', horizon: 6 }
    });
    const dez = computeIncomeCommitment('2026-12');
    const jan = computeIncomeCommitment('2027-01');
    const lvDez = monthLiveTotals('2026-12');

    tab = 'mes';
    MS = '2026-12';
    render();
    const htmlItem = document.getElementById('main').innerHTML;

    act({ dataset: { act: 'commit-group', val: 'cat' }, closest: () => null });
    act({ dataset: { act: 'commit-origin', val: 'fora' }, closest: () => null });
    act({ dataset: { act: 'commit-focus', val: 'pedro' }, closest: () => null });
    const htmlCatForaPedro = document.getElementById('main').innerHTML;

    // Renda zero não gera NaN nem Infinity
    S.off = S.off.filter(o => o.kind !== 'receita');
    const zeroInc = computeIncomeCommitment('2026-12');
    render();
    const htmlZeroInc = document.getElementById('main').innerHTML;

    ({ dez, jan, lvDez, htmlItem, htmlCatForaPedro, zeroInc, htmlZeroInc })
  `, ctx);

  // Rendas: Fam = 20000, C = 12000, P = 8000
  approx(res.dez.recFam, 20000, 'renda família');
  approx(res.dez.recC, 12000, 'renda Cristian');
  approx(res.dez.recP, 8000, 'renda Pedro');

  const findIt = (d, nome) => d.allItems.find(x => x.nome === nome);
  const alug = findIt(res.dez, 'Aluguel');
  const cond = findIt(res.dez, 'Condomínio');
  const carroDez = findIt(res.dez, 'Financiamento Carro');
  const carroJan = findIt(res.jan, 'Financiamento Carro');
  const puc = findIt(res.dez, 'PUC Mensalidade');

  approx(alug.pctFam, 15.0, 'Aluguel % família');
  approx(alug.pctC, 12.5, 'Aluguel % Cristian');
  approx(alug.pctP, 18.75, 'Aluguel % Pedro');

  approx(cond.pctFam, 5.0, 'Condomínio % família');
  approx(cond.pctC, 100 * (500 / 12000), 'Condomínio % Cristian');
  approx(cond.pctP, 6.25, 'Condomínio % Pedro');

  // Carro em dez/26 (acordo 100% Pedro) vs jan/27 (50/50)
  approx(carroDez.pctFam, 10.0, 'Carro dez/26 % família');
  approx(carroDez.pctC, 0, 'Carro dez/26 % Cristian (acordo 100% Pedro)');
  approx(carroDez.pctP, 25.0, 'Carro dez/26 % Pedro (acordo 100% Pedro)');
  approx(carroJan.pctC, 100 * (1000 / 12000), 'Carro jan/27 volta 50/50 Cristian');
  approx(carroJan.pctP, 12.5, 'Carro jan/27 volta 50/50 Pedro');

  // PUC no cartão (100% Cristian)
  approx(puc.pctFam, 6.0, 'PUC % família');
  approx(puc.pctC, 10.0, 'PUC % Cristian');
  approx(puc.pctP, 0, 'PUC % Pedro');

  // Sem dupla contagem de pagoPor="Cartao"
  assert.equal(res.dez.allItems.filter(x => /Seguro/i.test(x.nome)).length, 1, 'Seguro pago no cartão não deve duplicar');

  // Reconciliação exata com monthLiveTotals
  approx(res.dez.totals.fam.gastoTotal, res.lvDez.totC + res.lvDez.totP, 'total gasto família reconcilia com monthLiveTotals');
  approx(res.dez.totals.cristian.gastoTotal, res.lvDez.totC, 'total gasto Cristian reconcilia');
  approx(res.dez.totals.pedro.gastoTotal, res.lvDez.totP, 'total gasto Pedro reconcilia');

  // Categoria Moradia (Aluguel + Condomínio = 4000)
  const moradia = res.dez.categories.find(c => c.cat === 'Moradia');
  approx(moradia.valFam, 4000, 'Moradia total');
  approx(moradia.pctFam, 20.0, 'Moradia % família');
  approx(moradia.pctC, 100 * (2000 / 12000), 'Moradia % Cristian');
  approx(moradia.pctP, 25.0, 'Moradia % Pedro');

  // UI renderizada e filtros
  const sliceCommit = html => {
    const start = html.indexOf('class="panel commit-panel"');
    const end = html.indexOf('Análises e Detalhamento', start);
    return html.slice(start, end);
  };
  const commitItem = sliceCommit(res.htmlItem);
  const commitCatForaPedro = sliceCommit(res.htmlCatForaPedro);
  assert.ok(commitItem.includes('Comprometimento da Renda') && commitItem.includes('cm-commit') && commitItem.includes('Aluguel') && commitItem.includes('Condomínio'), 'painel e itens renderizados no Resumo do Mês');
  assert.ok(commitCatForaPedro.includes('Moradia') && commitCatForaPedro.includes('SUBTOTAL FILTRADO') && !commitCatForaPedro.includes('PUC Mensalidade') && !commitCatForaPedro.includes('Educação'), 'filtro Por Categoria + Fixas & Fora + Pedro funciona corretamente');

  // Renda zero segura
  assert.equal(res.zeroInc.totals.fam.pctTotal, null, 'renda zero retorna pct null');
  assert.ok(res.htmlZeroInc.includes('Nenhuma receita ativa encontrada') && !res.htmlZeroInc.includes('NaN') && !res.htmlZeroInc.includes('Infinity'), 'renda zero exibe aviso sem NaN/Infinity');
});

console.log(`\nResultado: ${passed} passou(aram), ${failed} falhou(aram).\n`);
if (failed > 0) process.exit(1);
