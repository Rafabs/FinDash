// Histórico da carteira: "fotos" (registros) da carteira em datas diferentes, guardadas na aba "Histórico" do XLSX.
// Cada registro tem uma linha por ativo (papel, ou produto de renda fixa) com quantidade, preço, valor aplicado e valor atual.
import { buildProducts } from './products.js'
import { isPrevidencia } from './data.js'

const n0 = (v) => Number(v) || 0
const r2 = (v) => Math.round(n0(v) * 100) / 100
const r6 = (v) => Math.round(n0(v) * 1e6) / 1e6
const p2 = (v) => String(v).padStart(2, '0')
const keyNorm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9$ ]+/g, ' ').replace(/\s+/g, ' ').trim()
export const isoDate = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
const toDate = (s) => new Date(`${String(s).slice(0, 10)}T12:00:00`)
export const CLASSES = { RF: 'Renda fixa', RV: 'Renda variável', PREV: 'Previdência' }

const classeDe = (e) => (e.lotes[0] && isPrevidencia(e.lotes[0]) ? 'PREV' : e.kind === 'rv' ? 'RV' : 'RF')

// uma linha por ativo da carteira, na data informada
export function snapshotCarteira(data, date) {
  const ents = buildProducts(data).filter((e) => e.ativo)
  const total = ents.reduce((s, e) => s + e.atual, 0)
  return ents.map((e) => ({
    DATA: date, CHAVE: e.id, ATIVO: e.title, PAPEL: e.papel || '', CLASSE: classeDe(e), TIPO_PRODUTO: e.tipoProduto || '', PRODUTO: e.produto || '', BANCO: (e.bancos || []).join(', '),
    QTD: r6(e.qtd), PRECO: r6(e.preco), PRECO_MEDIO: r6(e.precoMedio), VLR_APLICADO: r2(e.aplicado), VLR_ATUAL: r2(e.atual),
    RENTAB: r2(e.rend), RENTAB_PCT: r6(e.varp), PESO_PCT: total ? r6(e.atual / total) : 0, PROV_TOTAL: r2(e.provTotal),
  }))
}
const ordena = (l) => [...l].sort((a, b) => String(a.DATA).localeCompare(String(b.DATA)) || String(a.ATIVO).localeCompare(String(b.ATIVO), 'pt-BR'))
// um registro por data: gerar de novo na mesma data substitui o anterior
export const addSnapshot = (hist, rows, date) => ordena([...(hist || []).filter((r) => r.DATA !== date), ...rows])
export const removeSnapshot = (hist, date) => (hist || []).filter((r) => r.DATA !== date)

// Migra chaves criadas por versões anteriores do importador de PDFs para as mesmas chaves da Carteira.
export function normalizeHistoryKeys(hist) {
  const unique = new Map()
  for (const row of hist || []) {
    const old = String(row.CHAVE || '')
    let CHAVE = old
    if (old.startsWith('RV:')) CHAVE = `rv|${row.PAPEL || old.slice(3)}`
    else if (old.startsWith('RF:') || old.startsWith('CC:')) {
      const parts = old.split(':')
      const cash = old.startsWith('CC:')
      const tipo = parts[1], produto = cash ? parts[1] : parts[2], banco = parts.slice(cash ? 2 : 3).join(':')
      CHAVE = `rf|${[tipo, produto, banco].map(keyNorm).join('|')}`
    }
    const legacy = CHAVE !== old
    const title = row.CLASSE === 'RV' && row.PAPEL ? row.PAPEL : keyNorm(row.TIPO_PRODUTO) !== keyNorm(row.PRODUTO) ? row.TIPO_PRODUTO : row.PRODUTO || row.TIPO_PRODUTO || row.ATIVO
    const value = legacy ? { ...row, CHAVE, ATIVO: title } : row
    unique.set(`${row.DATA}|${CHAVE}`, value)
  }
  return [...unique.values()].sort((a, b) => String(a.DATA).localeCompare(String(b.DATA)) || String(a.ATIVO).localeCompare(String(b.ATIVO), 'pt-BR'))
}

export const datas = (hist) => [...new Set((hist || []).map((r) => r.DATA))].sort()
// totais por data (patrimônio, aplicado e divisão por classe)
export function totais(hist) {
  const m = new Map()
  ;(hist || []).forEach((r) => {
    const t = m.get(r.DATA) || { data: r.DATA, atual: 0, aplicado: 0, n: 0, RF: 0, RV: 0, PREV: 0 }
    t.atual += n0(r.VLR_ATUAL); t.aplicado += n0(r.VLR_APLICADO); t.n += 1; t[r.CLASSE] = (t[r.CLASSE] || 0) + n0(r.VLR_ATUAL)
    m.set(r.DATA, t)
  })
  return [...m.values()].sort((a, b) => a.data.localeCompare(b.data)).map((t) => ({ ...t, rent: t.atual - t.aplicado, rentPct: t.aplicado ? (t.atual - t.aplicado) / t.aplicado : 0 }))
}
// ativos que já apareceram no histórico (inclusive os que saíram da carteira)
export function ativos(hist) {
  const m = new Map()
  ;(hist || []).forEach((r) => {
    const a = m.get(r.CHAVE)
    if (!a || r.DATA >= a.ultima) m.set(r.CHAVE, { chave: r.CHAVE, ativo: r.ATIVO, classe: r.CLASSE, tipoProduto: r.TIPO_PRODUTO || '', produto: r.PRODUTO || '', banco: r.BANCO || '', ultima: r.DATA, valor: n0(r.VLR_ATUAL), n: (a?.n || 0) + 1 })
    else a.n += 1
  })
  return [...m.values()].sort((a, b) => b.ultima.localeCompare(a.ultima) || b.valor - a.valor)
}
export const serieAtivo = (hist, chave) => (hist || []).filter((r) => r.CHAVE === chave).sort((a, b) => a.DATA.localeCompare(b.DATA))
// compara duas datas, ativo por ativo (dBase pode ser vazio: só mostra a data final)
export function comparar(hist, dBase, dFim) {
  const get = (d) => new Map((hist || []).filter((r) => r.DATA === d).map((r) => [r.CHAVE, r]))
  const a = dBase ? get(dBase) : new Map(), b = get(dFim)
  const out = []
  new Set([...a.keys(), ...b.keys()]).forEach((k) => {
    const x = a.get(k), y = b.get(k), ref = y || x
    const atual = n0(y?.VLR_ATUAL), antes = n0(x?.VLR_ATUAL), apl = n0(y?.VLR_APLICADO), aplAntes = n0(x?.VLR_APLICADO)
    out.push({ chave: k, ativo: ref.ATIVO, classe: ref.CLASSE, produto: ref.PRODUTO || '', banco: ref.BANCO || '', atual, antes: x ? antes : null, aplicado: apl, delta: x ? atual - antes : null, deltaPct: x && antes ? (atual - antes) / antes : null, aportes: x ? apl - aplAntes : null, rentab: n0(y?.RENTAB), rentPct: n0(y?.RENTAB_PCT), peso: n0(y?.PESO_PCT), status: !x && dBase ? 'novo' : !y ? 'saiu' : '' })
  })
  return out.sort((p, q) => q.atual - p.atual || q.antes - p.antes)
}
// valor aplicado acumulado pelas datas de aplicação dos lotes (linha de referência, mesmo sem registros)
export function aplicadoEm(lotes, date) {
  return lotes.reduce((s, r) => (String(r.DATA_APLICACAO || '').slice(0, 10) <= date ? s + n0(r.VLR_APLICACAO) : s), 0)
}
// datas mensais (último dia de cada mês) entre dois extremos, para a linha de referência
export function fimsDeMes(de, ate) {
  const out = []
  const a = toDate(de), b = toDate(ate)
  for (let y = a.getFullYear(), m = a.getMonth(); y < b.getFullYear() || (y === b.getFullYear() && m <= b.getMonth()); m++) {
    if (m > 11) { m = 0; y += 1 }
    const d = new Date(y, m + 1, 0)
    const s = isoDate(d)
    if (s >= de && s <= ate) out.push(s)
    if (y === b.getFullYear() && m >= b.getMonth()) break
  }
  return out
}

// exemplo: registros mensais dos últimos meses, reconstituídos a partir da carteira de exemplo
export function demoHistorico(data, meses = 8) {
  const hoje = new Date()
  const ents = buildProducts(data).filter((e) => e.ativo)
  // último dia de cada um dos meses anteriores, mais hoje
  const alvo = [...Array.from({ length: meses }, (_, i) => isoDate(new Date(hoje.getFullYear(), hoje.getMonth() - (meses - 1 - i), 0))), isoDate(hoje)]
  let hist = []
  alvo.forEach((d, idx) => {
    const rows = []
    ents.forEach((e, j) => {
      const lotes = e.lotes.filter((r) => String(r.DATA_APLICACAO).slice(0, 10) <= d)
      if (!lotes.length) return
      const ini = e.lotes.map((r) => String(r.DATA_APLICACAO).slice(0, 10)).sort()[0]
      const frac = Math.min(1, Math.max(0, (toDate(d) - toDate(ini)) / Math.max(1, toDate(isoDate(hoje)) - toDate(ini))))
      const apl = lotes.reduce((s, r) => s + n0(r.VLR_APLICACAO), 0), qtd = lotes.reduce((s, r) => s + n0(r.QTD_COMPRA), 0)
      const razao = e.aplicado ? e.atual / e.aplicado : 1
      const ruido = d === isoDate(hoje) ? 0 : Math.sin((j + 1) * (idx + 2)) * 0.012 // oscilação pequena e fixa nos meses passados
      const atual = d === isoDate(hoje) ? e.atual : apl * razao ** frac * (1 + (e.kind === 'rv' ? ruido * 3 : 0)) // renda fixa só cresce; renda variável oscila
      rows.push({ e, apl, qtd, atual })
    })
    const tot = rows.reduce((s, x) => s + x.atual, 0)
    hist = addSnapshot(hist, rows.map(({ e, apl, qtd, atual }) => ({
      DATA: d, CHAVE: e.id, ATIVO: e.title, PAPEL: e.papel || '', CLASSE: classeDe(e), TIPO_PRODUTO: e.tipoProduto || '', PRODUTO: e.produto || '', BANCO: (e.bancos || []).join(', '),
      QTD: r6(qtd), PRECO: e.kind === 'rv' && qtd ? r6(atual / qtd) : 0, PRECO_MEDIO: e.kind === 'rv' && qtd ? r6(apl / qtd) : 0, VLR_APLICADO: r2(apl), VLR_ATUAL: r2(atual),
      RENTAB: r2(atual - apl), RENTAB_PCT: apl ? r6((atual - apl) / apl) : 0, PESO_PCT: tot ? r6(atual / tot) : 0, PROV_TOTAL: 0,
    })), d)
  })
  return hist
}
