import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { newProductId, saveProduct } from '../lib/products'
import { useSettings } from '../store/settings'
import { inputCls, Modal } from './ui'

interface ImportRow {
  categoryId: string
  name: string
  code: string
  price: string
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/**
 * Import en masse d'articles (admin, bureau) : une ligne par article, collee depuis Excel (tabulations)
 * ou separee par des points-virgules. Permet de donner a chaque article son vrai code (reference),
 * absent par defaut du catalogue.
 */
export function ImportArticlesModal({ onClose }: { onClose: () => void }) {
  const { topCategories, childrenOf } = useSettings()

  const flatCats = useMemo(() => {
    const out: { id: string; label: string }[] = []
    for (const t of topCategories) {
      out.push({ id: t.id, label: t.label })
      for (const k of childrenOf(t.id)) out.push({ id: k.id, label: `${t.label} > ${k.label}` })
    }
    return out
  }, [topCategories, childrenOf])

  const findCategoryId = (label: string): string => {
    const n = norm(label)
    if (!n) return ''
    const leaf = (full: string) => norm(full.split(' > ').pop() || full)
    const exact = flatCats.find(c => norm(c.label) === n || leaf(c.label) === n)
    if (exact) return exact.id
    const partial = flatCats.find(c => leaf(c.label).includes(n) || n.includes(leaf(c.label)))
    return partial?.id ?? ''
  }

  const parseLines = (text: string): ImportRow[] =>
    text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
      const parts = (line.includes('\t') ? line.split('\t') : line.split(';')).map(p => p.trim())
      const [rawCategory = '', name = '', code = '', price = ''] = parts
      return { categoryId: findCategoryId(rawCategory), name, code, price }
    })

  const [text, setText] = useState('')
  const [rows, setRows] = useState<ImportRow[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(0)
  const [error, setError] = useState('')

  const preview = () => {
    setError('')
    const parsed = parseLines(text)
    if (!parsed.length) return setError('Collez au moins une ligne (une par article).')
    setRows(parsed)
  }

  const patch = (i: number, p: Partial<ImportRow>) => setRows(rs => rs!.map((r, k) => (k === i ? { ...r, ...p } : r)))
  const removeRow = (i: number) => setRows(rs => rs!.filter((_, k) => k !== i))
  const rowValid = (r: ImportRow) => !!r.categoryId && !!r.name.trim() && !!r.price.trim()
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

  return (
    <Modal title="Importer plusieurs articles" onClose={onClose} wide>
      <div className="space-y-4">
        {!rows ? (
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
        ) : (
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
        )}
      </div>
    </Modal>
  )
}
