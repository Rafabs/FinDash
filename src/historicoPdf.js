import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()
const entityNorm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9$ ]+/g, ' ').replace(/\s+/g, ' ').trim()
const iso = (s) => {
  const m = String(s || '').match(/\b(\d{2})[/.](\d{2})[/.](\d{4})\b/)
  return m ? `${m[3]}-${m[2]}-${m[1]}` : ''
}
const amount = (s) => {
  const v = String(s || '').replace(/R\$|\s/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.')
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const HEADERS = [
  ['DATA_APLICACAO', /DATA DA|DATA DA APLICACAO/], ['QTD', /QTD(?:\.|ADE)? COMPRA/], ['PRECO', /PRECO UNITARIO/],
  ['PAPEL', /PAPEL|ATIVO|TICKER/], ['APLICADO', /VALOR DA APLICACAO/], ['BANCO', /INSTITUICAO|BANCO|CORRETORA/],
  ['CNPJ', /CNPJ/], ['TIPO_PRODUTO', /^TIPO$/], ['PRODUTO', /^PRODUTO$/], ['DIVIDENDOS', /DIVIDENDOS/],
  ['TIPO_ATIVO', /^TIPO$/], ['CLASSE', /^COLUNA1$|TIPO INV|CLASSE/], ['ATUAL', /TOTAL ATUALIZADO|VALOR ATUAL/],
  ['ATUALIZACAO', /ULTIMA ATUALIZACAO/], ['DIAS', /DIAS CORRIDOS/], ['RENDIMENTO', /RENDIMENTO BRUTO/],
  ['VARIACAO', /VAR\.?(?:IACAO)?\s*\(%\)/], ['IOF', /^IOF$/], ['REND_DIA', /REND\.?\s*\/\s*DIA/],
  ['RESGATE', /^RESGATE$/], ['VALOR_RESGATE', /VALOR RESGATE/], ['DATA_RESGATE', /DATA RESGATE/],
]

function linesOf(items) {
  const lines = []
  for (const item of items.filter((x) => x.str?.trim())) {
    const y = item.transform[5]
    let line = lines.find((l) => Math.abs(l.y - y) < 2.2)
    if (!line) { line = { y, items: [] }; lines.push(line) }
    line.items.push({ x: item.transform[4], text: item.str.trim() })
  }
  return lines.map((l) => ({ y: l.y, items: l.items.sort((a, b) => a.x - b.x) })).sort((a, b) => b.y - a.y)
}

function readHeaders(lines) {
  let best = new Map()
  const clusters = []
  const cue = /(DATA|APLIC|QTD|PRECO|PAPEL|VALOR|INSTITU|CNPJ|TIPO|PRODUTO|DIVID|ATUALIZ|DIAS|RENDIMENTO|IOF|RESGATE|VAR)/
  for (const line of lines) {
    if (!cue.test(norm(line.items.map((i) => i.text).join(' ')))) continue
    const cluster = clusters.at(-1)
    if (cluster && Math.abs(cluster.at(-1).y - line.y) <= 3.4) cluster.push(line)
    else clusters.push([line])
  }
  for (const cluster of clusters) {
    const items = cluster.flatMap((line) => line.items).sort((a, b) => a.x - b.x)
    const full = norm(items.map((i) => i.text).join(' '))
    const headers = new Map()
    const typeHits = items.filter((i) => norm(i.text) === 'TIPO')
    if (typeHits.length >= 2) { headers.set('TIPO_PRODUTO', typeHits[0].x); headers.set('TIPO_ATIVO', typeHits[1].x) }
    for (const [key, re] of HEADERS) {
      if (key === 'TIPO_PRODUTO' || key === 'TIPO_ATIVO') continue
      const hit = items.find((i) => re.test(norm(i.text)))
      if (hit) headers.set(key, hit.x)
      else if (re.test(full)) {
        const at = full.search(re)
        let cursor = 0
        for (const item of items) {
          const token = norm(item.text)
          if (at <= cursor + token.length) { headers.set(key, item.x); break }
          cursor += token.length + 1
        }
      }
    }
    if (headers.size > best.size) best = headers
  }
  return best
}

function cellsFromLine(line, headers) {
  const cols = [...headers].sort((a, b) => a[1] - b[1])
  const out = {}
  let moneyKey = ''
  for (const item of line.items) {
    if (/^(RF|RV|PREV)$/i.test(item.text)) { out.CLASSE = item.text.toUpperCase(); continue }
    let index = cols.findIndex(([, x], i) => i < cols.length - 1 && item.x < (x + cols[i + 1][1]) / 2 - 3)
    if (index < 0) index = cols.length - 1
    let key = cols[index]?.[0]
    if (/^-?R\$$/i.test(item.text)) moneyKey = key
    else if (moneyKey) { key = moneyKey; moneyKey = '' }
    if (key) out[key] = `${out[key] || ''} ${item.text}`.trim()
  }
  return out
}

const validPapel = (s) => !!s && !['N/A', '-', '—'].includes(norm(s))

export async function parseHistoricoPdf(file) {
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
  const lines = []
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p)
    lines.push(...linesOf((await page.getTextContent()).items))
  }
  const allText = lines.map((l) => l.items.map((i) => i.text).join(' ')).join('\n')
  const headers = readHeaders(lines)
  const required = ['DATA_APLICACAO', 'QTD', 'PRECO', 'PAPEL', 'APLICADO', 'BANCO', 'TIPO_PRODUTO', 'PRODUTO', 'ATUAL', 'ATUALIZACAO']
  const missing = required.filter((key) => !headers.has(key))
  if (missing.length) throw new Error('O PDF não corresponde ao modelo reconhecido. Não encontrei as colunas: ' + missing.join(', '))

  const rows = []
  for (const line of lines) {
    const c = cellsFromLine(line, headers)
    const appliedOn = iso(c.DATA_APLICACAO)
    const updatedOn = iso(c.ATUALIZACAO)
    if (!appliedOn || !updatedOn) continue
    const qtd = amount(c.QTD), aplicado = amount(c.APLICADO), atual = amount(c.ATUAL)
    const produto = String(c.PRODUTO || '').trim()
    const papel = String(c.PAPEL || '').trim()
    if (!qtd || (!atual && !aplicado) || (!validPapel(papel) && !produto)) continue
    rows.push({ appliedOn, updatedOn, qtd, aplicado, atual, preco: amount(c.PRECO), papel, produto, banco: String(c.BANCO || '').trim(), tipo: String(c.TIPO_PRODUTO || '').trim(), tipoAtivo: String(c.TIPO_ATIVO || '').trim(), classeOrigem: String(c.CLASSE || '').trim() })
  }
  if (!rows.length) throw new Error('Encontrei as colunas, mas não consegui ler as posições. Verifique se o PDF mantém as linhas da tabela selecionáveis.')

  // A planilha do modelo guarda várias atualizações de conta corrente como linhas históricas.
  // Para cada PDF, usa o estado mais recente da conta; os demais ativos somam seus lotes.
  const date = rows.map((r) => r.updatedOn).sort().at(-1)
  const accounts = new Map()
  const holdings = new Map()
  for (const r of rows) {
    const account = /^CONTA CORRENTE$|^CONTA DE PAGAMENTO$/.test(norm(r.tipo))
    const rv = validPapel(r.papel)
    const key = account
      ? `CC:${norm(r.produto)}:${norm(r.banco)}`
      : rv ? `RV:${norm(r.papel)}` : `RF:${norm(r.tipo)}:${norm(r.produto)}:${norm(r.banco)}`
    const map = account ? accounts : holdings
    if (account) {
      const old = map.get(key)
      if (!old || r.updatedOn > old.updatedOn || (r.updatedOn === old.updatedOn && r.appliedOn > old.appliedOn)) map.set(key, { ...r, key })
      continue
    }
    const g = map.get(key) || { ...r, key, qtd: 0, aplicado: 0, atual: 0 }
    g.qtd += r.qtd
    g.aplicado += r.aplicado
    g.atual += r.atual
    if (r.updatedOn > g.updatedOn) g.updatedOn = r.updatedOn
    map.set(key, g)
  }

  const result = [...accounts.values(), ...holdings.values()].map((r) => {
    const rv = r.key.startsWith('RV:')
    const classe = /PREV|PGBL|VGBL/.test(norm(`${r.tipo} ${r.produto}`)) ? 'PREV' : /\bRV\b/.test(norm(r.classeOrigem)) || rv ? 'RV' : 'RF'
    const rent = r.atual - r.aplicado
    const chave = rv ? `rv|${r.papel}` : `rf|${[r.tipo, r.produto, r.banco].map(entityNorm).join('|')}`
    const ativo = rv ? r.papel : entityNorm(r.tipo) !== entityNorm(r.produto) ? r.tipo : r.produto || r.tipo
    return {
      DATA: date, CHAVE: chave, ATIVO: ativo, PAPEL: validPapel(r.papel) ? r.papel : '',
      CLASSE: classe, TIPO_PRODUTO: r.tipo, PRODUTO: r.produto, BANCO: r.banco,
      QTD: r.qtd, PRECO: rv && r.qtd ? r.atual / r.qtd : r.preco, PRECO_MEDIO: r.qtd ? r.aplicado / r.qtd : 0,
      VLR_APLICADO: r.aplicado, VLR_ATUAL: r.atual, RENTAB: rent, RENTAB_PCT: r.aplicado ? rent / r.aplicado : 0,
      PESO_PCT: 0, PROV_TOTAL: 0,
    }
  })
  const total = result.reduce((s, r) => s + r.VLR_ATUAL, 0)
  result.forEach((r) => { r.PESO_PCT = total ? r.VLR_ATUAL / total : 0 })
  if (!result.length) throw new Error('Não encontrei posições de carteira válidas no PDF.')
  return { date, rows: result }
}

export async function importHistoricoPdfs(files) {
  const snapshots = await Promise.all([...files].map(parseHistoricoPdf))
  return { snapshots, dates: snapshots.map((s) => s.date), assets: snapshots.reduce((n, s) => n + s.rows.length, 0) }
}
