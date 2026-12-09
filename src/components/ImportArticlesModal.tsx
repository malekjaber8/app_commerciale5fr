import { useMemo, useState } from 'react'
import { Layers, PackagePlus, X } from 'lucide-react'
import { CUSTOM_PREFIX, isCustomId, newProductId, saveProduct } from '../lib/products'
import { useSettings } from '../store/settings'
import { Field, inputCls, Modal } from './ui'

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

function useFlatCategories() {
  const { topCategories, childrenOf } = useSettings()
  return useMemo(() => {
    const out: { id: string; label: string }[] = []
    for (const t of topCategories) {
      out.push({ id: t.id, label: t.label })
      for (const k of childrenOf(t.id)) out.push({ id: k.id, label: `${t.label} > ${k.label}` })
    }
    return out
  }, [topCategories, childrenOf])
}

function findCategoryId(flatCats: { id: string; label: string }[], label: string): string {
  const n = norm(label)
  if (!n) return ''
  const leaf = (full: string) => norm(full.split(' > ').pop() || full)
  const exact = flatCats.find(c => norm(c.label) === n || leaf(c.label) === n)
  if (exact) return exact.id
  const partial = flatCats.find(c => leaf(c.label).includes(n) || n.includes(leaf(c.label)))
  return partial?.id ?? ''
}

const splitLine = (line: string) => (line.includes('\t') ? line.split('\t') : line.split(';')).map(p => p.trim())

/** Retire le nom de l'article du debut d'une designation pour n'en garder que la variante (ex : "Tissu Estampe Dore C1" -> "C1"). */
function stripArticleName(designation: string, articleName: string): string {
  const n = norm(articleName)
  const d = designation.trim()
  if (n && norm(d).startsWith(n)) {
    const rest = d.slice(articleName.trim().length).replace(/^[\s,;:/-]+/, '').trim()
    if (rest) return rest
  }
  return d
}

// --- Mode "plusieurs articles differents" (une ligne = un article, une seule variante) ---

interface MultiRow { categoryId: string; name: string; code: string; price: string }

function MultiArticleImport({ flatCats, onClose }: { flatCats: { id: string; label: string }[]; onClose: () => void }) {
  const [text, setText] = useState('')
  const [rows, setRows] = useState<MultiRow[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(0)
  const [error, setError] = useState('')

  const parseLines = (t: string): MultiRow[] =>
    t.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
      const [rawCategory = '', name = '', code = '', price = ''] = splitLine(line)
      return { categoryId: findCategoryId(flatCats, rawCategory), name, code, price }
    })

  const preview = () => {
    setError('')
    const parsed = parseLines(text)
    if (!parsed.length) return setError('Collez au moins une ligne (une par article).')
    setRows(parsed)
  }

  const patch = (i: number, p: Partial<MultiRow>) => setRows(rs => rs!.map((r, k) => (k === i ? { ...r, ...p } : r)))
  const removeRow = (i: number) => setRows(rs => rs!.filter((_, k) => k !== i))
  const rowValid = (r: MultiRow) => !!r.categoryId && !!r.name.trim() && !!r.price.trim()
  const allValid = rows != null && rows.length > 0 && rows.every(rowValid)

  const submit = async () => {
    if (!rows) return
    setBusy(true); setError(''); setDone(0)
    try {
      for (const r of rows) {
        const price = parseFloat(r.price.replace(',', '.').replace(/[^0-9.]/g, ''))
        await saveProduct(newProductId(), {
          name: r.name.trim(), desc: '', categoryId: r.categoryId, unit: '',
          variants: [{ label: 'Standard', price: Number.isNaN(price) ? null : price, ...(r.code.trim() ? { code: r.code.trim() } : {}) }],
          images: [],
        })
        setDone(d => d + 1)
      }
      onClose()
    } catch {
      setError('Import interrompu. Verifiez la connexion et reessayez (les articles deja importes restent enregistres).')
      setBusy(false)
    }
  }

  if (!rows) return (
    <>
      <p className="text-sm text-slate-600">
        Collez une ligne par article, au format <b>Categorie ; Nom ; Code ; Prix</b> (copier-coller depuis Excel fonctionne aussi).
      </p>
      <textarea rows={10} className={inputCls + ' font-mono text-xs'} value={text} onChange={e => setText(e.target.value)}
        placeholder={'Carcasses ; Carcasse Bois Modele 7 ; CB007 ; 310\nAccessoires ; Boule en bois 6cm ; BB006 ; 6.5'} />
      {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</div>}
      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600">Annuler</button>
        <button onClick={preview} className="rounded-xl bg-navy px-6 py-2 text-sm font-bold text-white">Verifier</button>
      </div>
    </>
  )

  return (
    <>
      <div className="max-h-96 space-y-2 overflow-y-auto">
        {rows.map((r, i) => (
          <div key={i} className={`grid grid-cols-[1fr_1fr_90px_90px_28px] items-center gap-1.5 rounded-lg p-1.5 ${rowValid(r) ? '' : 'bg-red-50'}`}>
            <select className={inputCls} value={r.categoryId} onChange={e => patch(i, { categoryId: e.target.value })}>
              <option value="">— categorie —</option>
              {flatCats.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <input className={inputCls} value={r.name} onChange={e => patch(i, { name: e.target.value })} />
            <input className={inputCls} value={r.code} onChange={e => patch(i, { code: e.target.value })} placeholder="Ref." />
            <input className={inputCls} value={r.price} onChange={e => patch(i, { price: e.target.value })} placeholder="Prix" />
            <button onClick={() => removeRow(i)} className="rounded p-1.5 text-slate-400 hover:bg-red-100 hover:text-red-600"><X size={14} /></button>
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-500">{rows.length} article{rows.length > 1 ? 's' : ''}. Les lignes en rouge ont une categorie, un nom ou un prix manquant — corrigez-les avant d'importer.</p>
      {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</div>}
      <div className="flex justify-end gap-2">
        <button onClick={() => setRows(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600">Retour</button>
        <button onClick={submit} disabled={busy || !allValid} className="rounded-xl bg-navy px-6 py-2 text-sm font-bold text-white disabled:opacity-60">
          {busy ? `Import... (${done}/${rows.length})` : `Importer ${rows.length} article${rows.length > 1 ? 's' : ''}`}
        </button>
      </div>
    </>
  )
}

// --- Mode "un article, plusieurs variantes" (ex : un tissu en plusieurs coloris) ---

interface VariantRow { label: string; code: string; price: string; duplicate?: boolean }

function SingleArticleImport({ flatCats, onClose }: { flatCats: { id: string; label: string }[]; onClose: () => void }) {
  const { settings, save, articles, products } = useSettings()
  const [target, setTarget] = useState<'new' | 'existing'>('new')
  const [categoryId, setCategoryId] = useState(flatCats[0]?.id ?? '')
  const [name, setName] = useState('')
  const [targetId, setTargetId] = useState('')
  const [text, setText] = useState('')
  const [rows, setRows] = useState<VariantRow[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const inCategory = useMemo(() => articles.filter(a => a.categoryId === categoryId), [articles, categoryId])
  const targetArticle = target === 'existing' ? (inCategory.find(a => a.id === targetId) ?? null) : null
  const effectiveName = target === 'existing' ? (targetArticle?.name ?? '') : name
  const existingLabels = useMemo(() => new Set((targetArticle?.variants ?? []).map(v => norm(v.label))), [targetArticle])

  const preview = () => {
    setError('')
    if (target === 'new' && !name.trim()) return setError("Donnez le nom de l'article.")
    if (target === 'existing' && !targetArticle) return setError("Choisissez l'article auquel ajouter ces variantes.")
    const parsed = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
      const [designation = '', code = '', price = ''] = splitLine(line)
      const label = stripArticleName(designation, effectiveName)
      return { label, code, price, duplicate: existingLabels.has(norm(label)) }
    })
    if (!parsed.length) return setError('Collez au moins une ligne (une par variante).')
    setRows(parsed)
  }

  const patch = (i: number, p: Partial<VariantRow>) => setRows(rs => rs!.map((r, k) => (k === i ? { ...r, ...p } : r)))
  const removeRow = (i: number) => setRows(rs => rs!.filter((_, k) => k !== i))
  const rowValid = (r: VariantRow) => !!r.label.trim() && !!r.price.trim()
  const newRows = rows?.filter(r => !r.duplicate) ?? []
  const allValid = rows != null && rows.length > 0 && rows.every(rowValid) && newRows.length > 0

  const submit = async () => {
    if (!rows || !allValid) return
    setBusy(true); setError('')
    try {
      const variants = newRows.map(r => {
        const price = parseFloat(r.price.replace(',', '.').replace(/[^0-9.]/g, ''))
        return { label: r.label.trim(), price: Number.isNaN(price) ? null : price, ...(r.code.trim() ? { code: r.code.trim() } : {}) }
      })
      if (target === 'existing' && targetArticle) {
        if (isCustomId(targetArticle.id)) {
          const p = products.find(x => x.id === targetArticle.id.slice(CUSTOM_PREFIX.length))
          if (!p) throw new Error('missing')
          await saveProduct(p.id, { name: p.name, desc: p.desc, categoryId: p.categoryId, unit: p.unit, images: p.images, variants: [...p.variants, ...variants] })
        } else {
          await save({ ...settings, extraVariants: { ...settings.extraVariants, [targetArticle.id]: [...(settings.extraVariants?.[targetArticle.id] ?? []), ...variants] } })
        }
      } else {
        await saveProduct(newProductId(), { name: name.trim(), desc: '', categoryId, unit: '', variants, images: [] })
      }
      onClose()
    } catch {
      setError('Enregistrement impossible. Verifiez la connexion et les regles Firestore.')
      setBusy(false)
    }
  }

  if (!rows) return (
    <>
      <div className="grid gap-2 sm:grid-cols-2">
        <button onClick={() => setTarget('new')} className={`rounded-xl border-2 px-3 py-2 text-left text-sm font-semibold ${target === 'new' ? 'border-teal bg-teal/10 text-navy' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>Nouvel article</button>
        <button onClick={() => setTarget('existing')} className={`rounded-xl border-2 px-3 py-2 text-left text-sm font-semibold ${target === 'existing' ? 'border-teal bg-teal/10 text-navy' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>Ajouter a un article deja cree</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Categorie *">
          <select className={inputCls} value={categoryId} onChange={e => { setCategoryId(e.target.value); setTargetId('') }}>
            {flatCats.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Field>
        {target === 'existing' ? (
          <Field label="Article existant *">
            <select className={inputCls} value={targetId} onChange={e => setTargetId(e.target.value)}>
              <option value="">{inCategory.length ? 'Choisir dans cette categorie...' : 'Aucun article dans cette categorie'}</option>
              {inCategory.map(a => <option key={a.id} value={a.id}>{a.name} ({a.variants.length} variante{a.variants.length > 1 ? 's' : ''})</option>)}
            </select>
          </Field>
        ) : (
          <Field label="Nom de l'article *">
            <input className={inputCls} value={name} onChange={e => setName(e.target.value)} placeholder="Ex : Tissu Estampe Dore" />
          </Field>
        )}
      </div>
      {targetArticle && (
        <div className="rounded-xl bg-slate-50 p-3">
          <div className="mb-1 text-xs font-semibold text-slate-600">Deja dans « {targetArticle.name} » :</div>
          <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
            {targetArticle.variants.map(v => <span key={v.label} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600">{v.label}</span>)}
          </div>
        </div>
      )}
      <p className="text-sm text-slate-600">
        Collez une ligne par variante, au format <b>Designation ; Code ; Prix</b> (la designation complete ou juste la variante, ex « C1 »).
      </p>
      <textarea rows={10} className={inputCls + ' font-mono text-xs'} value={text} onChange={e => setText(e.target.value)}
        placeholder={'Tissu Estampe Dore C1 ; TSU067 ; 15\nTissu Estampe Dore C2 ; TSU068 ; 15\nTissu Estampe Dore C4 ; TSU070 ; 15'} />
      {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</div>}
      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600">Annuler</button>
        <button onClick={preview} className="rounded-xl bg-navy px-6 py-2 text-sm font-bold text-white">Verifier</button>
      </div>
    </>
  )

  return (
    <>
      <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm"><b>{effectiveName}</b> — <span className="text-slate-500">{flatCats.find(c => c.id === categoryId)?.label}</span></div>
      <div className="max-h-96 space-y-2 overflow-y-auto">
        {rows.map((r, i) => (
          <div key={i} className={`grid grid-cols-[1fr_120px_110px_28px] items-center gap-1.5 rounded-lg p-1.5 ${r.duplicate ? 'bg-slate-100 opacity-60' : rowValid(r) ? '' : 'bg-red-50'}`}>
            <input className={inputCls} value={r.label} onChange={e => patch(i, { label: e.target.value })} placeholder="Variante" />
            <input className={inputCls} value={r.code} onChange={e => patch(i, { code: e.target.value })} placeholder="Ref." />
            <input className={inputCls} value={r.price} onChange={e => patch(i, { price: e.target.value })} placeholder="Prix" />
            <button onClick={() => removeRow(i)} className="rounded p-1.5 text-slate-400 hover:bg-red-100 hover:text-red-600"><X size={14} /></button>
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-500">
        {newRows.length} nouvelle{newRows.length > 1 ? 's' : ''} variante{newRows.length > 1 ? 's' : ''} a ajouter
        {rows.length > newRows.length ? ` (${rows.length - newRows.length} deja presente${rows.length - newRows.length > 1 ? 's' : ''}, grisee${rows.length - newRows.length > 1 ? 's' : ''} et ignoree${rows.length - newRows.length > 1 ? 's' : ''}).` : '.'}
      </p>
      {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</div>}
      <div className="flex justify-end gap-2">
        <button onClick={() => setRows(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600">Retour</button>
        <button onClick={submit} disabled={busy || !allValid} className="rounded-xl bg-navy px-6 py-2 text-sm font-bold text-white disabled:opacity-60">
          {busy ? 'Enregistrement...' : target === 'existing' ? `Ajouter ${newRows.length} variante${newRows.length > 1 ? 's' : ''}` : `Creer l'article avec ${newRows.length} variante${newRows.length > 1 ? 's' : ''}`}
        </button>
      </div>
    </>
  )
}

/**
 * Import en masse d'articles (admin, bureau), colle depuis Excel/un listing imprime.
 * Deux modes : un seul article avec plusieurs variantes (ex : un tissu en plusieurs coloris,
 * chacun avec son propre code), ou plusieurs articles differents en une fois (un code = un article).
 */
export function ImportArticlesModal({ onClose }: { onClose: () => void }) {
  const flatCats = useFlatCategories()
  const [mode, setMode] = useState<'single' | 'multi'>('single')

  return (
    <Modal title="Importer des articles" onClose={onClose} wide>
      <div className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-2">
          <button onClick={() => setMode('single')} className={`flex items-center gap-3 rounded-xl border-2 p-3 text-left ${mode === 'single' ? 'border-teal bg-teal/10' : 'border-slate-200 hover:bg-slate-50'}`}>
            <Layers size={20} className={mode === 'single' ? 'text-teal-dark' : 'text-slate-400'} />
            <div><div className="text-sm font-bold text-navy">Un article, plusieurs variantes</div><div className="text-xs text-slate-500">Ex : un tissu en plusieurs coloris</div></div>
          </button>
          <button onClick={() => setMode('multi')} className={`flex items-center gap-3 rounded-xl border-2 p-3 text-left ${mode === 'multi' ? 'border-teal bg-teal/10' : 'border-slate-200 hover:bg-slate-50'}`}>
            <PackagePlus size={20} className={mode === 'multi' ? 'text-teal-dark' : 'text-slate-400'} />
            <div><div className="text-sm font-bold text-navy">Plusieurs articles differents</div><div className="text-xs text-slate-500">Un code = un article</div></div>
          </button>
        </div>
        {mode === 'single' ? <SingleArticleImport flatCats={flatCats} onClose={onClose} /> : <MultiArticleImport flatCats={flatCats} onClose={onClose} />}
      </div>
    </Modal>
  )
}
