import { useMemo, useRef, useState } from 'react'
import { itemPaid } from './data.js'
import { nowYM } from './period.js'
import './VeiculosView.css'

const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const monthLabel = (ym) => { const [y, m] = ym.split('-'); return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) }

export default function VeiculosView({ rows = [], vehicles = [], onSave, onUpdateItem }) {
  const [selected, setSelected] = useState('')
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(false)
  const [groups, setGroups] = useState([])
  const [categories, setCategories] = useState([])
  const [month, setMonth] = useState('')
  const [kmEditing, setKmEditing] = useState(false)
  const [columnWidths, setColumnWidths] = useState([])
  const tableRef = useRef(null)
  const headers = ['Mês', 'Grupo', 'Categoria', 'Despesa', 'Km', 'Observação', 'Valor', 'Pago', 'Pendente']
  const groupNames = useMemo(() => [...new Set(rows.map((r) => String(r.TIPO_CONTA || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [rows])
  const vehicle = vehicles.find((v) => v.nome === selected)
  const currentMonth = nowYM()
  const groupsFor = (selectedGroups) => {
    const parents = new Map(rows.map((r) => [String(r.TIPO_CONTA || '').trim(), String(r.PAI || '').trim()]).filter(([name]) => name))
    const included = new Set(selectedGroups)
    let changed = true
    while (changed) {
      changed = false
      parents.forEach((parent, child) => { if (parent && included.has(parent) && !included.has(child)) { included.add(child); changed = true } })
    }
    return included
  }
  const entries = useMemo(() => {
    if (!vehicle) return []
    const included = groupsFor(vehicle.grupos)
    return rows.map((r, rowIndex) => ({ r, rowIndex })).filter(({ r }) => !month || String(r.DATA).slice(0, 7) === month)
      .flatMap(({ r, rowIndex }) => (r.ITENS || []).map((it, itemIndex) => ({ it, itemIndex, r, rowIndex })).filter(({ it, r }) => included.has(r.TIPO_CONTA) || (vehicle.categorias || []).some((c) => c.grupo === r.TIPO_CONTA && c.nome === String(it.CATEGORIA || '').trim()))
        .map(({ it, itemIndex, r, rowIndex }) => ({ date: String(r.DATA).slice(0, 7), group: r.TIPO_CONTA, category: it.CATEGORIA || '', name: it.NOME || '(Sem descrição)', value: Number(it.VALOR) || 0, paid: itemPaid(it, String(r.DATA).slice(0, 7), currentMonth), km: it.KM ?? '', observation: it.OBSERVACAO || '', rowIndex, itemIndex })))
      .sort((a, b) => b.date.localeCompare(a.date) || a.group.localeCompare(b.group, 'pt-BR'))
  }, [rows, vehicle, month, currentMonth])
  const total = entries.reduce((s, e) => s + e.value, 0)
  const paid = entries.reduce((s, e) => s + Math.min(Math.max(e.paid, 0), Math.max(e.value, 0)), 0)
  const pending = entries.reduce((s, e) => s + Math.max(0, e.value - e.paid), 0)
  const groupsSummary = [...new Set(entries.map((e) => e.group))].map((group) => ({ group, total: entries.filter((e) => e.group === group).reduce((s, e) => s + e.value, 0) })).sort((a, b) => b.total - a.total)
  const fitColumn = (index) => {
    const table = tableRef.current
    if (!table) return
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')
    let width = 54
    table.querySelectorAll('thead tr, tbody tr').forEach((row) => {
      const cell = row.cells?.[index]
      if (!cell) return
      const style = getComputedStyle(cell)
      ctx.font = style.font
      const text = ctx.measureText(cell.textContent.trim()).width
      const input = cell.querySelector('input')
      const inputWidth = input ? ctx.measureText(input.value || '').width + 34 : 0
      width = Math.max(width, text + inputWidth + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 16)
    })
    setColumnWidths((old) => { const next = [...old]; next[index] = Math.min(520, Math.ceil(width)); return next })
  }
  const fitAllColumns = () => headers.forEach((_, index) => fitColumn(index))
  const selectVehicle = (v) => { setSelected(v.nome); setName(v.nome); setGroups(v.grupos || []); setCategories(v.categorias || []); setEditing(false); setKmEditing(false) }
  const startNew = () => { setSelected(''); setName(''); setGroups([]); setCategories([]); setEditing(true); setKmEditing(false) }
  const save = () => {
    const nome = name.trim()
    if (!nome || (!groups.length && !categories.length)) return
    const next = { nome, grupos: groups, categorias: categories }
    onSave([...vehicles.filter((v) => v.nome.toLocaleLowerCase() !== nome.toLocaleLowerCase()), next].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')))
    setSelected(nome); setName(nome); setEditing(false)
  }
  const remove = () => {
    onSave(vehicles.filter((v) => v.nome !== selected))
    startNew()
  }

  return <section className="vehicle-view">
    <div className="vehicle-head"><div><h2>🚗 Veículos</h2><p className="muted">Acompanhe os gastos usando grupos/contas já lançados em Despesas. Cada grupo pode ser atribuído a um veículo.</p></div><button onClick={startNew}>＋ Novo veículo</button></div>
    {!vehicles.length && !name && <div className="card"><h3>Cadastre seu primeiro veículo</h3><p className="muted">Vincule grupos inteiros ou categorias específicas dos itens, como Combustível e Manutenção dentro do cartão de crédito.</p></div>}
    <div className="vehicle-layout">
      <div className="card vehicle-list"><h3>Seus veículos</h3>{vehicles.map((v) => { const n = (v.grupos || []).length + (v.categorias || []).length; return <button key={v.nome} className={'vehicle-choice' + (selected === v.nome ? ' on' : '')} onClick={() => selectVehicle(v)}><span>🚘</span><b>{v.nome}</b><small>{n} vínculo{n === 1 ? '' : 's'}</small></button> })}{!vehicles.length && <small className="muted">Ainda não há veículos cadastrados.</small>}</div>
      <div className="vehicle-content">
        {(editing || !vehicle) && <div className="card vehicle-editor"><h3>{vehicle ? 'Editar veículo' : 'Novo veículo'}</h3><label>Nome<input className="cell" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Nissan Kicks" /></label><h4>Grupos e categorias</h4><p className="muted">Selecione o grupo inteiro ou marque apenas as categorias de despesa que pertencem ao veículo.</p><div className="vehicle-groups">{groupNames.map((g) => { const owner = vehicles.find((v) => v.nome !== selected && (groupsFor(v.grupos).has(g) || (v.categorias || []).some((c) => c.grupo === g))); const cats = [...new Set(rows.filter((r) => r.TIPO_CONTA === g).flatMap((r) => r.ITENS || []).map((it) => String(it.CATEGORIA || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')); return <div className="vehicle-group-option" key={g}><label><input type="checkbox" checked={groups.includes(g)} disabled={!!owner} onChange={(e) => setGroups((old) => e.target.checked ? [...old, g] : old.filter((x) => x !== g))} />{g}{owner && <small> · {owner.nome}</small>}</label>{cats.map((cat) => { const assigned = vehicles.find((v) => v.nome !== selected && (v.categorias || []).some((c) => c.grupo === g && c.nome === cat)); const checked = categories.some((c) => c.grupo === g && c.nome === cat); return <label className="vehicle-category-option" key={cat}><input type="checkbox" checked={checked} disabled={!!owner || !!assigned || groups.includes(g)} onChange={(e) => setCategories((old) => e.target.checked ? [...old, { grupo: g, nome: cat }] : old.filter((c) => c.grupo !== g || c.nome !== cat))} />{cat}{(owner || assigned) && <small> · {(owner || assigned).nome}</small>}</label> })}</div> })}{!groupNames.length && <small className="muted">Cadastre grupos primeiro na aba Despesas.</small>}</div><div className="actions"><button onClick={save} disabled={!name.trim() || (!groups.length && !categories.length)}>Salvar veículo</button>{vehicle && <button className="danger" onClick={remove}>Excluir veículo</button>}</div></div>}
        {vehicle && !editing && <>
          <div className="vehicle-title"><div><h2>{vehicle.nome}</h2><p className="muted">{[...(vehicle.grupos || []), ...(vehicle.categorias || []).map((c) => `${c.grupo} · ${c.nome}`)].join(' · ')}</p></div><button className="sec" onClick={() => { setEditing(true); setKmEditing(false) }}>Editar vínculos</button></div>
          <div className="toolbar"><label>Período<select className="cell" value={month} onChange={(e) => setMonth(e.target.value)}><option value="">Todo o histórico</option>{[...new Set(rows.map((r) => String(r.DATA).slice(0, 7)))].sort().reverse().map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select></label></div>
          <div className="cards"><div className="card kpi"><span className="ic">💸</span><small>Total lançado</small><b>{brl(total)}</b><small>{entries.length} itens no {month ? monthLabel(month) : 'histórico'}</small></div><div className="card kpi"><span className="ic">✅</span><small>Pago</small><b className="pos">{brl(paid)}</b></div><div className="card kpi"><span className="ic">⏳</span><small>Pendente</small><b>{brl(pending)}</b></div></div>
          <div className="card"><h3>Por grupo</h3>{groupsSummary.length ? <div className="vehicle-summary">{groupsSummary.map((g) => <div key={g.group}><span>{g.group}</span><b>{brl(g.total)}</b></div>)}</div> : <p className="muted">Nenhuma despesa nos grupos vinculados.</p>}</div>
          <div className="card vehicle-table-card"><div className="vehicle-table-head"><h3>Lançamentos</h3><div className="vehicle-table-actions"><button type="button" className="sec sm" onClick={fitAllColumns}>↔ Ajustar colunas</button><button type="button" className="sec sm" onClick={() => setKmEditing((v) => !v)}>{kmEditing ? '🔓 Concluir edição' : '🔒 Editar Km e observações'}</button></div></div><div className="table-scroll"><table ref={tableRef}><colgroup>{headers.map((_, index) => <col key={index} style={columnWidths[index] ? { width: `${columnWidths[index]}px` } : undefined} />)}</colgroup><thead><tr>{headers.map((label, index) => <th key={label}>{label}<button type="button" className="vehicle-col-fit" title="Duplo clique para ajustar esta coluna" aria-label={`Ajustar coluna ${label}`} onDoubleClick={() => fitColumn(index)} /></th>)}</tr></thead><tbody>{entries.map((e, i) => <tr key={`${e.date}-${e.group}-${e.name}-${i}`}><td>{monthLabel(e.date)}</td><td>{e.group}</td><td>{e.category || '—'}</td><td>{e.name}</td><td><input className="cell vehicle-km-input" type="text" inputMode="numeric" pattern="[0-9]*" aria-label={`Quilometragem de ${e.name} em ${monthLabel(e.date)}`} disabled={!kmEditing} value={e.km} onChange={(event) => { const value = event.target.value.replace(/\D/g, ''); onUpdateItem?.(e.rowIndex, e.itemIndex, { KM: value === '' ? '' : Number(value) }) }} /></td><td><input className="cell vehicle-observation-input" type="text" maxLength="500" aria-label={`Observação de ${e.name} em ${monthLabel(e.date)}`} disabled={!kmEditing} value={e.observation} onChange={(event) => onUpdateItem?.(e.rowIndex, e.itemIndex, { OBSERVACAO: event.target.value })} /></td><td>{brl(e.value)}</td><td>{brl(Math.min(e.paid, Math.max(e.value, 0)))}</td><td>{brl(Math.max(0, e.value - e.paid))}</td></tr>)}{!entries.length && <tr><td colSpan="9" className="muted">Sem lançamentos para este veículo.</td></tr>}</tbody>{entries.length > 0 && <tfoot><tr><th colSpan="6">Total</th><th>{brl(total)}</th><th>{brl(paid)}</th><th>{brl(pending)}</th></tr></tfoot>}</table></div></div>
        </>}
      </div>
    </div>
  </section>
}
