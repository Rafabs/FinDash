import { useMemo, useRef, useState } from 'react'
import { ComposedChart, Area, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import { brl } from './Dashboard.jsx'
import { alertDialog, confirmDialog } from './dialog.js'
import { buildProducts } from './products.js'
import { snapshotCarteira, isoDate, datas, totais, ativos, serieAtivo, comparar, aplicadoEm, fimsDeMes, CLASSES } from './historico.js'

const TT = { contentStyle: { background: 'var(--card)', border: '1px solid var(--bd)', borderRadius: 10, color: 'var(--tx)' }, cursor: { fill: 'var(--hover)' } }
const COR = { Patrimonio: '#00d2be', Aplicado: '#94a3b8', RF: '#3b82f6', RV: '#f59e0b', PREV: '#8b5cf6' }
const compact = (v) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `${(v / 1e3).toFixed(0)}k` : String(Math.round(v)))
const pct = (v, d = 1) => (v == null ? '—' : `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })}%`)
const dm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '')
const dmy = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '')
const sgn = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '')
const PERIODOS = [['tudo', 'Tudo'], ['12', '12 meses'], ['6', '6 meses'], ['3', '3 meses']]

// Histórico da carteira: registros ("fotos") guardados na aba Histórico do XLSX, para ver a evolução do total e de cada ativo
export default function HistoricoView({ data, onGenerate, onImportPdfs, onDelete, onGo }) {
  const hoje = useMemo(() => new Date(), [])
  const hojeISO = isoDate(hoje)
  const hist = data.historico || []
  const [periodo, setPeriodo] = useState('tudo')
  const [sel, setSel] = useState('')
  const [emPct, setEmPct] = useState(false)
  const [gerar, setGerar] = useState(null) // data escolhida no modal (null = fechado)
  const pdfInput = useRef(null)
  const [importandoPdf, setImportandoPdf] = useState(false)

  const todas = useMemo(() => datas(hist), [hist])
  const limite = periodo === 'tudo' ? '' : isoDate(new Date(hoje.getFullYear(), hoje.getMonth() - Number(periodo), hoje.getDate()))
  const dts = useMemo(() => todas.filter((d) => !limite || d >= limite), [todas, limite])
  const histP = useMemo(() => hist.filter((r) => dts.includes(r.DATA)), [hist, dts])
  const tot = useMemo(() => totais(histP), [histP])
  const ult = tot.at(-1), ant = tot.at(-2), prim = tot[0]
  const ents = useMemo(() => buildProducts(data).filter((e) => e.ativo), [data])
  const lotes = useMemo(() => ents.flatMap((e) => e.lotes), [ents])
  const diasSemRegistro = todas.length ? Math.round((new Date(`${hojeISO}T12:00:00`) - new Date(`${todas.at(-1)}T12:00:00`)) / 864e5) : null

  // evolução do patrimônio + linha de referência do aplicado (pelas datas de aplicação dos lotes)
  const evolucao = useMemo(() => {
    const ini = dts[0] || ''
    if (!ini) return []
    const snap = new Map(tot.map((t) => [t.data, t]))
    const xs = [...new Set([...dts, ...fimsDeMes(ini, hojeISO)])].sort()
    return xs.map((x) => ({ x, Patrimonio: snap.get(x)?.atual ?? null, Aplicado: aplicadoEm(lotes, x) }))
  }, [dts, tot, lotes, hojeISO])
  const composicao = useMemo(() => tot.map((t) => ({ x: t.data, RF: t.RF || 0, RV: t.RV || 0, PREV: t.PREV || 0 })), [tot])

  // tabela de ativos: último registro contra o anterior
  const linhas = useMemo(() => (ult ? comparar(histP, ant?.data, ult.data) : []), [histP, ult, ant])
  const nomesRepetidos = useMemo(() => {
    const m = new Map()
    linhas.forEach((l) => m.set(l.ativo, (m.get(l.ativo) || 0) + 1))
    return m
  }, [linhas])
  const lista = useMemo(() => ativos(hist), [hist])
  const nomesRepetidosLista = useMemo(() => {
    const m = new Map()
    lista.forEach((a) => m.set(a.ativo, (m.get(a.ativo) || 0) + 1))
    return m
  }, [lista])
  const chave = sel && lista.some((a) => a.chave === sel) ? sel : linhas[0]?.chave || lista[0]?.chave || ''
  const serie = useMemo(() => serieAtivo(histP, chave), [histP, chave])
  const a0 = serie[0], a1 = serie.at(-1)
  const info = lista.find((a) => a.chave === chave)

  const aportes = ult && prim && ult !== prim ? ult.aplicado - prim.aplicado : null
  const variacao = ult && prim && ult !== prim ? ult.atual - prim.atual : null
  const valorizacao = variacao != null ? variacao - aportes : null
  const previa = useMemo(() => (gerar ? snapshotCarteira(data, gerar) : []), [data, gerar])
  const previaTotal = previa.reduce((s, r) => s + r.VLR_ATUAL, 0)
  const importarPdfs = async (e) => {
    const files = [...(e.target.files || [])]
    e.target.value = ''
    if (!files.length) return
    setImportandoPdf(true)
    try {
      const { dates, assets } = await onImportPdfs(files)
      setPeriodo('tudo')
      await alertDialog({ title: 'Histórico atualizado', icon: '📄', message: `${dates.length} PDF${dates.length === 1 ? '' : 's'} importado${dates.length === 1 ? '' : 's'} · ${assets} ativo${assets === 1 ? '' : 's'}.`, detail: `Datas: ${[...new Set(dates)].sort().map(dmy).join(', ')}` })
    } catch (err) {
      await alertDialog({ title: 'Não foi possível importar o PDF', icon: '⚠️', message: err?.message || 'Confira se o arquivo corresponde ao modelo da carteira e contém texto selecionável.' })
    } finally { setImportandoPdf(false) }
  }
  const botaoPdf = <><input ref={pdfInput} type="file" accept=".pdf,application/pdf" multiple hidden onChange={importarPdfs} /><button type="button" className="sec" onClick={() => pdfInput.current?.click()} disabled={importandoPdf}>{importandoPdf ? 'Lendo PDFs…' : '📄 Anexar PDFs'}</button></>

  const excluir = async (d) => {
    if (await confirmDialog({ title: 'Excluir registro', icon: '🗑️', message: `Excluir o registro de ${dmy(d)}?`, detail: 'Só este registro é apagado do histórico; a carteira não muda.', confirmLabel: 'Excluir', danger: true })) onDelete(d)
  }

  if (!ents.length && !hist.length) {
    return <section className="card hist-vazio"><h2>🕰️ Histórico da carteira</h2><p className="muted">Anexe os PDFs do relatório da carteira para criar registros históricos ou cadastre os investimentos manualmente.</p><div className="hist-acoes">{botaoPdf}<button type="button" className="sec" onClick={() => onGo('carteira')}>Ir para a Carteira</button></div></section>
  }

  return <>
    <section className="hist-intro">
      <div>
        <span className="renda-eyebrow">HISTÓRICO DA CARTEIRA</span>
        <h2>Como a carteira evoluiu</h2>
        <p>Cada registro guarda uma “foto” da carteira (quantidade, preço, aplicado e valor atual de cada ativo) na aba <b>Histórico</b> do XLSX. Quanto mais registros, melhor a análise por ativo.</p>
      </div>
      <div className="hist-acoes">
        {botaoPdf}
        <button type="button" onClick={() => setGerar(hojeISO)} disabled={!ents.length}>📸 Gerar histórico</button>
        <div className="chips" role="group" aria-label="Período">{PERIODOS.map(([k, l]) => <button key={k} type="button" className={`chip-btn${periodo === k ? ' on' : ''}`} onClick={() => setPeriodo(k)}>{l}</button>)}</div>
      </div>
    </section>

    {diasSemRegistro != null && diasSemRegistro > 30 && <p className="hist-aviso">⏰ O último registro é de {dmy(todas.at(-1))} ({diasSemRegistro} dias). Gere um novo para manter a evolução em dia.</p>}
    {!todas.length && <p className="card hist-aviso">Ainda não há registros. Clique em <b>Gerar histórico</b> para guardar a carteira de hoje; repita de tempos em tempos (por exemplo, no fim de cada mês).</p>}

    {tot.length > 0 && (
      <div className="cards hist-kpis">
        <div className="card kpi"><span className="ic">💼</span><small>Patrimônio no último registro</small><b>{brl(ult.atual)}</b><small className="muted">{dmy(ult.data)}{ant ? ` · ${ult.atual - ant.atual >= 0 ? '+' : ''}${brl(ult.atual - ant.atual)} desde ${dm(ant.data)}` : ''}</small></div>
        <div className="card kpi"><span className="ic">📈</span><small>Variação no período</small><b className={sgn(variacao)}>{variacao != null ? `${variacao >= 0 ? '+' : ''}${brl(variacao)}` : '—'}</b><small className="muted">{variacao != null ? `${dm(prim.data)} a ${dm(ult.data)}` : 'precisa de 2 registros'}</small></div>
        <div className="card kpi"><span className="ic">🌱</span><small>Aportes x valorização</small><b className={sgn(valorizacao)}>{valorizacao != null ? `${valorizacao >= 0 ? '+' : ''}${brl(valorizacao)}` : '—'}</b><small className="muted">{aportes != null ? `valorização · aportes líquidos ${brl(aportes)}` : 'precisa de 2 registros'}</small></div>
        <div className="card kpi"><span className="ic">🧮</span><small>Rentabilidade acumulada</small><b className={sgn(ult.rent)}>{pct(ult.rentPct)}</b><small className="muted">{brl(ult.rent)} sobre {brl(ult.aplicado)} aplicados</small></div>
      </div>
    )}

    {evolucao.length > 0 && (
      <section className="card hist-chart-card">
        <h3>Evolução do patrimônio</h3>
        <small className="muted">A linha tracejada é o valor aplicado acumulado pelas datas de aplicação da carteira atual; a área é o valor de cada registro.</small>
        <div className="hist-chart">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={evolucao} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <defs><linearGradient id="histPatr" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor={COR.Patrimonio} stopOpacity={0.35} /><stop offset="95%" stopColor={COR.Patrimonio} stopOpacity={0} /></linearGradient></defs>
              <CartesianGrid vertical={false} /><XAxis dataKey="x" tickFormatter={dm} fontSize={11} minTickGap={22} /><YAxis fontSize={11} tickFormatter={compact} width={52} domain={['auto', 'auto']} />
              <Tooltip formatter={(v, n) => [brl(v), n]} labelFormatter={dmy} {...TT} /><Legend />
              <Area type="monotone" dataKey="Patrimonio" name="Patrimônio (registros)" stroke={COR.Patrimonio} strokeWidth={2} fill="url(#histPatr)" dot connectNulls />
              <Line type="monotone" dataKey="Aplicado" name="Aplicado (pelas aplicações)" stroke={COR.Aplicado} strokeWidth={1.5} strokeDasharray="5 4" dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>
    )}

    {composicao.length > 0 && (
      <section className="card hist-chart-card">
        <div className="hist-head"><h3>Composição por classe</h3><label className="hist-toggle"><input type="checkbox" checked={emPct} onChange={(e) => setEmPct(e.target.checked)} /> Em %</label></div>
        <div className="hist-chart short">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={composicao} stackOffset={emPct ? 'expand' : 'none'} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} /><XAxis dataKey="x" tickFormatter={dm} fontSize={11} minTickGap={16} /><YAxis fontSize={11} tickFormatter={emPct ? (v) => `${Math.round(v * 100)}%` : compact} width={52} />
              <Tooltip formatter={(v, n) => [brl(v), n]} labelFormatter={dmy} {...TT} /><Legend />
              {Object.entries(CLASSES).map(([k, l]) => <Bar key={k} dataKey={k} name={l} stackId="c" fill={COR[k]} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    )}

    {linhas.length > 0 && (
      <section className="card hist-tabela">
        <h3>Ativos no último registro</h3>
        <small className="muted">Comparados com {ant ? dmy(ant.data) : 'o registro anterior (ainda não há)'}. Clique num ativo para analisar a evolução dele.</small>
        <div className="wrap"><table>
          <thead><tr><th>Ativo</th><th>Classe</th><th className="r">Valor atual</th><th className="r">Variação</th><th className="r">Aportes</th><th className="r">Valorização</th><th className="r">Rentab. total</th><th className="r">Peso</th></tr></thead>
          <tbody>{linhas.map((l) => {
            const val = l.delta != null && l.aportes != null ? l.delta - l.aportes : null
            const detalhe = [l.produto ? `Produto: ${l.produto}` : '', l.banco ? `Instituição: ${l.banco}` : ''].filter(Boolean).join(' · ')
            return (
              <tr key={l.chave} className={`hist-linha${l.chave === chave ? ' sel' : ''}`} onClick={() => setSel(l.chave)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setSel(l.chave) }}>
                <td><b>{l.ativo}</b>{l.status === 'novo' && <span className="hist-tag novo">novo</span>}{l.status === 'saiu' && <span className="hist-tag saiu">saiu</span>}{nomesRepetidos.get(l.ativo) > 1 && <small className="muted" style={{ display: 'block', marginTop: 3, fontSize: 10, lineHeight: 1.35, maxWidth: 360, whiteSpace: 'normal' }}>{detalhe || l.chave}</small>}</td>
                <td>{CLASSES[l.classe] || l.classe}</td>
                <td className="r">{brl(l.atual)}</td>
                <td className={`r ${sgn(l.delta)}`}>{l.delta != null ? `${brl(l.delta)} (${pct(l.deltaPct)})` : '—'}</td>
                <td className="r">{l.aportes != null ? brl(l.aportes) : '—'}</td>
                <td className={`r ${sgn(val)}`}>{val != null ? brl(val) : '—'}</td>
                <td className={`r ${sgn(l.rentab)}`}>{l.status === 'saiu' ? '—' : `${brl(l.rentab)} (${pct(l.rentPct)})`}</td>
                <td className="r">{l.status === 'saiu' ? '—' : pct(l.peso)}</td>
              </tr>
            )
          })}</tbody>
        </table></div>
      </section>
    )}

    {lista.length > 0 && (
      <section className="card hist-ativo">
        <div className="hist-head">
          <h3>Análise por ativo</h3>
          <select value={chave} onChange={(e) => setSel(e.target.value)} aria-label="Ativo">
            {Object.entries(CLASSES).map(([k, l]) => { const g = lista.filter((a) => a.classe === k); return g.length ? <optgroup key={k} label={l}>{g.map((a) => { const detalhe = [a.produto !== a.ativo ? a.produto : '', a.banco].filter(Boolean).join(' · '); const identificador = nomesRepetidosLista.get(a.ativo) > 1 ? ` · ${detalhe || a.chave}` : ''; return <option key={a.chave} value={a.chave}>{a.ativo}{identificador}{a.ultima < (todas.at(-1) || '') ? ' (saiu)' : ''}</option> })}</optgroup> : null })}
          </select>
        </div>
        {serie.length === 0 && <p className="muted">Este ativo não tem registros no período escolhido.</p>}
        {serie.length > 0 && <>
          <div className="cards hist-kpis small">
            <div className="card kpi"><small>Valor atual</small><b>{brl(a1.VLR_ATUAL)}</b><small className="muted">{dmy(a1.DATA)}</small></div>
            <div className="card kpi"><small>Variação no período</small><b className={sgn(a1.VLR_ATUAL - a0.VLR_ATUAL)}>{serie.length > 1 ? brl(a1.VLR_ATUAL - a0.VLR_ATUAL) : '—'}</b><small className="muted">{serie.length > 1 ? `aportes ${brl(a1.VLR_APLICADO - a0.VLR_APLICADO)} · valorização ${brl(a1.VLR_ATUAL - a0.VLR_ATUAL - (a1.VLR_APLICADO - a0.VLR_APLICADO))}` : 'precisa de 2 registros'}</small></div>
            <div className="card kpi"><small>Rentabilidade acumulada</small><b className={sgn(a1.RENTAB)}>{pct(a1.RENTAB_PCT)}</b><small className="muted">{brl(a1.RENTAB)}</small></div>
            {a1.PRECO > 0 && <div className="card kpi"><small>Preço</small><b>{brl(a1.PRECO)}</b><small className="muted">{serie.length > 1 && a0.PRECO ? `${pct(a1.PRECO / a0.PRECO - 1)} desde ${dm(a0.DATA)}` : `preço médio ${brl(a1.PRECO_MEDIO)}`}</small></div>}
            <div className="card kpi"><small>Peso na carteira</small><b>{pct(a1.PESO_PCT)}</b><small className="muted">{info ? CLASSES[info.classe] : ''}</small></div>
          </div>
          <div className="hist-chart short">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={serie.map((r) => ({ x: r.DATA, Atual: r.VLR_ATUAL, Aplicado: r.VLR_APLICADO }))} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} /><XAxis dataKey="x" tickFormatter={dm} fontSize={11} minTickGap={16} /><YAxis fontSize={11} tickFormatter={compact} width={52} domain={['auto', 'auto']} />
                <Tooltip formatter={(v, n) => [brl(v), n]} labelFormatter={dmy} {...TT} /><Legend />
                <Area type="monotone" dataKey="Atual" name="Valor atual" stroke={COR.Patrimonio} strokeWidth={2} fill="url(#histPatr)" dot />
                <Line type="stepAfter" dataKey="Aplicado" name="Aplicado" stroke={COR.Aplicado} strokeWidth={1.5} strokeDasharray="5 4" dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="wrap"><table>
            <thead><tr><th>Data</th><th className="r">Qtd.</th><th className="r">Preço</th><th className="r">Aplicado</th><th className="r">Valor atual</th><th className="r">Rentab.</th><th className="r">Peso</th></tr></thead>
            <tbody>{[...serie].reverse().map((r) => <tr key={r.DATA}><td>{dmy(r.DATA)}</td><td className="r">{r.QTD.toLocaleString('pt-BR', { maximumFractionDigits: 4 })}</td><td className="r">{r.PRECO > 0 ? brl(r.PRECO) : '—'}</td><td className="r">{brl(r.VLR_APLICADO)}</td><td className="r">{brl(r.VLR_ATUAL)}</td><td className={`r ${sgn(r.RENTAB)}`}>{brl(r.RENTAB)} ({pct(r.RENTAB_PCT)})</td><td className="r">{pct(r.PESO_PCT)}</td></tr>)}</tbody>
          </table></div>
        </>}
      </section>
    )}

    {todas.length > 0 && (
      <details className="card hist-registros">
        <summary>Registros guardados ({todas.length})</summary>
        <div className="wrap"><table>
          <thead><tr><th>Data</th><th className="r">Ativos</th><th className="r">Patrimônio</th><th className="r">Aplicado</th><th /></tr></thead>
          <tbody>{totais(hist).reverse().map((t) => <tr key={t.data}><td>{dmy(t.data)}</td><td className="r">{t.n}</td><td className="r">{brl(t.atual)}</td><td className="r">{brl(t.aplicado)}</td><td className="r"><button type="button" className="sec sm" onClick={() => excluir(t.data)}>🗑 Excluir</button></td></tr>)}</tbody>
        </table></div>
      </details>
    )}

    {gerar != null && (
      <div className="overlay" onClick={() => setGerar(null)}>
        <div className="modal" role="dialog" aria-modal="true" aria-label="Gerar histórico" onClick={(e) => e.stopPropagation()}>
          <h3>📸 Gerar histórico</h3>
          <p className="muted">Guarda a carteira como está agora, ativo por ativo, na aba <b>Histórico</b> do XLSX. Depois de gerar, exporte o XLSX para guardar.</p>
          <label className="hist-data">Data do registro<input className="cell" type="date" value={gerar} max={hojeISO} onChange={(e) => setGerar(e.target.value)} /></label>
          <p className="hist-previa"><b>{previa.length}</b> ativo{previa.length === 1 ? '' : 's'} · patrimônio <b>{brl(previaTotal)}</b></p>
          {todas.includes(gerar) && <p className="anexo-warn">Já existe um registro em {dmy(gerar)}: ele será substituído.</p>}
          <div className="actions">
            <button type="button" className="sec" onClick={() => setGerar(null)}>Cancelar</button>
            <button type="button" disabled={!gerar || !previa.length} onClick={() => { onGenerate(gerar); setGerar(null); setPeriodo('tudo') }}>Gerar histórico</button>
          </div>
        </div>
      </div>
    )}
  </>
}
