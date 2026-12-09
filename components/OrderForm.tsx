'use client'

import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { apiFetch } from '@/lib/api'
import { prepareImageForUpload } from '@/lib/image-resize'
import SupplierMailDialog from '@/components/SupplierMailDialog'
import { SHIPPING_METHODS, SHIPPING_METHOD_LABELS, type ImportResult, type MatchKind, type Order, type ShippingAddress, type ShippingMethod } from '@/lib/order-types'

interface ProductOption { productId: number; sku: string; name: string }

interface LineState {
  key: string
  product_id: number | '' | 'later' // 'later' = product not in WooCommerce yet, assign afterwards
  quantity: string
  supplier_code: string | null
  supplier_description: string | null
  match: MatchKind | null // null = added by hand
  suggested_product_id: number | null
  manualDescription: boolean // no supplier text from a document, so the user types it when assigning later
}

export interface OrderFormHandle {
  // Adds products as new lines; products already in the order are skipped
  addProducts: (items: { productId: number; quantity: number | null }[]) => void
}

interface Props {
  supplierId: number
  products: ProductOption[]
  order?: Order
  onSaved: () => void
  onCancel: () => void
  // Draft: every change is saved automatically; "Bestelling plaatsen" turns it into an order
  draft?: boolean
  onLinesChange?: (productIds: number[]) => void
  ref?: React.Ref<OrderFormHandle>
}

type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error'
const AUTOSAVE_DELAY_MS = 700
const RETRY_DELAY_MS = 5000

const MATCH_STYLES: Record<MatchKind, { dot: string; label: string }> = {
  memory: { dot: 'bg-success', label: 'Uit geheugen' },
  confident: { dot: 'bg-success/60', label: 'Gekoppeld' },
  uncertain: { dot: 'bg-warning', label: 'Controleren' },
  none: { dot: 'bg-danger', label: 'Kies product' },
}

const ACCEPT = 'image/png,image/jpeg,image/webp,application/pdf'
let keySeq = 0
const newKey = () => `l${++keySeq}`

function emptyLine(): LineState {
  return { key: newKey(), product_id: '', quantity: '', supplier_code: null, supplier_description: null, match: null, suggested_product_id: null, manualDescription: true }
}

// Line fields are flex items with their own width, so the base has no w-full (it beat w-24 and wrapped every field)
const fieldClass = 'text-[13px] px-3 py-2 rounded-lg bg-surface-0 border border-border-subtle text-text-primary'
const inputClass = `w-full ${fieldClass}`
const labelClass = 'text-[11px] text-text-tertiary font-semibold uppercase tracking-wider block mb-1'

function lineFromOrder(l: Order['lines'][number], draft: boolean): LineState {
  // In a draft a line without product and text was simply not filled in yet
  const later = !draft || !!(l.supplier_code || l.supplier_description)
  return {
    key: newKey(),
    product_id: l.product_id ?? (later ? 'later' : ''),
    quantity: draft && l.quantity === 0 ? '' : String(l.quantity),
    supplier_code: l.supplier_code,
    supplier_description: l.supplier_description,
    match: null,
    suggested_product_id: l.product_id,
    manualDescription: !l.supplier_code,
  }
}

const isBlank = (l: LineState) => l.product_id === '' && !l.quantity && !l.supplier_code && !l.supplier_description

export default function OrderForm({ supplierId, products, order, onSaved, onCancel, draft = false, onLinesChange, ref }: Props) {
  // Local date: toISOString would give yesterday between midnight and 01:00/02:00
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const [orderDate, setOrderDate] = useState(order?.order_date || today)
  const [supplierRef, setSupplierRef] = useState(order?.supplier_ref || '')
  const [arrival, setArrival] = useState(order?.expected_arrival || '')
  const [notes, setNotes] = useState(order?.notes || '')
  const [addressId, setAddressId] = useState<number | null>(order?.shipping_address_id ?? null)
  const [methods, setMethods] = useState<ShippingMethod[]>(order?.shipping_methods ?? [])
  const [addresses, setAddresses] = useState<ShippingAddress[] | null>(null)
  const [lines, setLines] = useState<LineState[]>(() => order
    ? order.lines.map(l => lineFromOrder(l, draft))
    : [emptyLine()])
  const [analyzing, setAnalyzing] = useState(false)
  const [message, setMessage] = useState<{ kind: 'error' | 'warn' | 'info'; text: string } | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [saving, setSaving] = useState(false)
  const [mailOpen, setMailOpen] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const sortedProducts = [...products].sort((a, b) => a.name.localeCompare(b.name, 'nl'))
  // Products that exist in WooCommerce but are not published (e.g. disabled variations)
  const [unpublished, setUnpublished] = useState<ProductOption[]>([])
  useEffect(() => {
    apiFetch(`/api/products?unpublished_for=${supplierId}`).then(r => r.json())
      .then(data => setUnpublished(Array.isArray(data) ? data : []))
      .catch(() => setUnpublished([]))
  }, [supplierId])

  useEffect(() => {
    apiFetch('/api/shipping-addresses').then(r => r.json())
      .then(data => setAddresses(Array.isArray(data) ? data : []))
      .catch(() => setAddresses([]))
  }, [])

  function toggleMethod(m: ShippingMethod) {
    setMethods(prev => (prev.includes(m) ? prev.filter(x => x !== m) : SHIPPING_METHODS.filter(x => x === m || prev.includes(x))))
  }

  async function analyze(raw: File) {
    setMessage(null)
    setAnalyzing(true)
    try {
      const file = await prepareImageForUpload(raw)
      const body = new FormData()
      body.append('supplier_id', String(supplierId))
      body.append('file', file)
      const res = await apiFetch('/api/orders/import', { method: 'POST', body })
      const data = await res.json()
      if (!res.ok) {
        setMessage({ kind: 'error', text: data.error || 'Analyse mislukt' })
        return
      }
      const result = data as ImportResult
      if (result.order_date) setOrderDate(result.order_date)
      if (result.supplier_ref) setSupplierRef(result.supplier_ref)
      if (result.lines.length === 0) {
        setMessage({ kind: 'warn', text: 'Geen regels gevonden in het document. Vul de bestelling handmatig in.' })
        return
      }
      // Added to what is already in the order (empty lines are dropped)
      const imported = result.lines.map((l): LineState => ({
        key: newKey(),
        product_id: l.product_id ?? '',
        quantity: l.quantity > 0 ? String(l.quantity) : '',
        supplier_code: l.supplier_code,
        supplier_description: l.supplier_description,
        match: l.match,
        suggested_product_id: l.product_id,
        manualDescription: false,
      }))
      setLines(prev => [...prev.filter(l => !isBlank(l)), ...imported])
      const open = result.lines.filter(l => l.match === 'none' || l.match === 'uncertain').length
      if (result.truncated) {
        setMessage({ kind: 'warn', text: 'Het antwoord is afgekapt, mogelijk ontbreken regels. Verhoog "max tokens" voor "Bestelling uit document" in Instellingen.' })
      } else if (open > 0) {
        setMessage({ kind: 'info', text: `${result.lines.length} regels gevonden, ${open} om te controleren.` })
      } else {
        setMessage({ kind: 'info', text: `${result.lines.length} regels gevonden.` })
      }
    } catch {
      setMessage({ kind: 'error', text: 'Analyse mislukt. Probeer het opnieuw.' })
    } finally {
      setAnalyzing(false)
    }
  }

  // Paste a screenshot straight from the clipboard (new orders and drafts only)
  const canImport = !order || draft
  useEffect(() => {
    if (!canImport) return
    function onPaste(e: ClipboardEvent) {
      const file = Array.from(e.clipboardData?.files || []).find(f => ACCEPT.split(',').includes(f.type))
      if (!file) return
      e.preventDefault()
      analyze(file)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canImport, supplierId])

  function updateLine(key: string, patch: Partial<LineState>) {
    setLines(prev => prev.map(l => (l.key === key ? { ...l, ...patch } : l)))
  }

  useImperativeHandle(ref, () => ({
    addProducts(items) {
      setLines(prev => {
        const present = new Set(prev.map(l => l.product_id))
        const added = items
          .filter(i => !present.has(i.productId))
          .map(i => ({ ...emptyLine(), product_id: i.productId, quantity: i.quantity && i.quantity > 0 ? String(i.quantity) : '' }))
        return [...prev.filter(l => !isBlank(l)), ...added]
      })
    },
  }), [])

  const productIdsKey = lines.map(l => (typeof l.product_id === 'number' ? l.product_id : '')).join(',')
  useEffect(() => {
    onLinesChange?.(lines.flatMap(l => (typeof l.product_id === 'number' ? [l.product_id] : [])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productIdsKey])

  const lineComplete = (l: LineState) => parseInt(l.quantity, 10) >= 1 &&
    (typeof l.product_id === 'number' || (l.product_id === 'later' && !!(l.supplier_code || l.supplier_description?.trim())))
  // Lines left completely empty are skipped instead of blocking the save
  const filledLines = lines.filter(l => !isBlank(l))
  const canSave = filledLines.length > 0 && filledLines.every(lineComplete) && !saving && !analyzing

  function buildPayload(forLines: LineState[]) {
    return {
      ...(order ? { id: order.id } : {}),
      supplier_id: supplierId,
      // A cleared date field would make every autosave fail
      order_date: orderDate || today,
      supplier_ref: supplierRef,
      expected_arrival: arrival,
      notes,
      shipping_address_id: addressId,
      shipping_methods: methods,
      lines: forLines.map(l => {
        const quantity = parseInt(l.quantity, 10)
        return {
          product_id: typeof l.product_id === 'number' ? l.product_id : null,
          quantity: Number.isNaN(quantity) ? null : quantity,
          supplier_code: l.supplier_code,
          supplier_description: l.supplier_description,
          // Remember when the user picked or changed the product for a supplier line
          remember: typeof l.product_id === 'number' && !!(l.supplier_code || l.supplier_description) && l.product_id !== l.suggested_product_id,
        }
      }),
    }
  }

  // --- Autosave (drafts) ---
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const draftPayload = useRef<string>('')
  draftPayload.current = JSON.stringify(buildPayload(lines))
  const lastSaved = useRef(draftPayload.current)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlight = useRef(false)
  const placed = useRef(false)

  const saveDraftNow = useCallback(async () => {
    if (placed.current) return
    if (inFlight.current) return // the running save picks up the newest state when done
    const body = draftPayload.current
    if (body === lastSaved.current) { setSaveState('saved'); return }
    inFlight.current = true
    setSaveState('saving')
    let failed = false
    try {
      const res = await apiFetch('/api/orders', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body })
      if (!res.ok) throw new Error()
      lastSaved.current = body
      setSavedAt(new Date())
      setSaveState('saved')
    } catch {
      failed = true
      setSaveState('error')
    } finally {
      inFlight.current = false
    }
    if (placed.current) return
    if (failed) saveTimer.current = setTimeout(saveDraftNow, RETRY_DELAY_MS)
    else if (draftPayload.current !== lastSaved.current) saveTimer.current = setTimeout(saveDraftNow, AUTOSAVE_DELAY_MS)
  }, [])

  const payloadNow = draftPayload.current
  useEffect(() => {
    if (!draft || placed.current || payloadNow === lastSaved.current) return
    setSaveState('pending')
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(saveDraftNow, AUTOSAVE_DELAY_MS)
  }, [draft, payloadNow, saveDraftNow])

  // Leaving the page within the autosave delay still saves the last change
  useEffect(() => {
    if (!draft) return
    function flush() {
      if (placed.current || draftPayload.current === lastSaved.current) return
      fetch('/api/orders', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: draftPayload.current, keepalive: true })
      lastSaved.current = draftPayload.current
    }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [draft])

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!canSave) return
    setSaving(true)
    setMessage(null)
    if (draft) {
      placed.current = true
      if (saveTimer.current) clearTimeout(saveTimer.current)
    }
    try {
      const payload = { ...buildPayload(filledLines), ...(draft ? { status: 'ordered' } : {}) }
      const res = await apiFetch('/api/orders', {
        method: order ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        placed.current = false
        const data = await res.json().catch(() => ({}))
        setMessage({ kind: 'error', text: data.error || 'Opslaan mislukt' })
        return
      }
      onSaved()
    } catch {
      placed.current = false
      setMessage({ kind: 'error', text: 'Opslaan mislukt. Probeer het opnieuw.' })
    } finally {
      setSaving(false)
    }
  }

  const saveLabel = saveState === 'saving' || saveState === 'pending'
    ? 'Opslaan…'
    : saveState === 'error'
      ? 'Opslaan mislukt, wordt zo opnieuw geprobeerd'
      : savedAt
        ? `Concept opgeslagen om ${savedAt.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}`
        : 'Concept, wordt automatisch opgeslagen'

  const messageColor = message?.kind === 'error' ? 'text-danger' : message?.kind === 'warn' ? 'text-warning' : 'text-text-secondary'

  return (
    <div className="bg-surface-1 rounded-2xl border border-border-subtle p-4 mb-4 animate-row">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h3 className="text-[14px] font-semibold text-text-primary">
          {draft ? `Bestelling (concept #${order?.id})` : order ? `Bestelling #${order.id} bewerken` : 'Nieuwe bestelling'}
        </h3>
        {draft && (
          <span className={`text-[12px] ${saveState === 'error' ? 'text-danger' : 'text-text-tertiary'}`} aria-live="polite">{saveLabel}</span>
        )}
      </div>

      {canImport && (
        <div
          onDragOver={e => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files[0]; if (f) analyze(f) }}
          onClick={() => !analyzing && fileInput.current?.click()}
          className={`mb-4 rounded-xl border border-dashed px-4 py-5 text-center cursor-pointer transition-colors ${
            dragOver ? 'border-accent bg-accent/5' : 'border-border-subtle hover:bg-surface-2'
          }`}
        >
          <input
            ref={fileInput}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) analyze(f); e.target.value = '' }}
          />
          {analyzing ? (
            <p className="text-[13px] text-text-secondary">Document analyseren…</p>
          ) : (
            <>
              <p className="text-[13px] text-text-primary font-medium">Sleep een screenshot of pdf hierheen, plak (⌘V) of klik om te kiezen</p>
              <p className="text-[12px] text-text-tertiary mt-0.5">Claude zet de bestelling voor je klaar. Png, jpg, webp of pdf, max 10 MB.</p>
            </>
          )}
        </div>
      )}

      {message && <p className={`text-[12px] mb-3 ${messageColor}`}>{message.text}</p>}

      <form onSubmit={handleSave}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          <div>
            <label className={labelClass}>Besteldatum</label>
            <input type="date" required value={orderDate} onChange={e => setOrderDate(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Ordernummer fabrikant</label>
            <input type="text" value={supplierRef} onChange={e => setSupplierRef(e.target.value)} className={inputClass} placeholder="Optioneel" />
          </div>
          <div>
            <label className={labelClass}>Verwachte aankomst</label>
            <input type="date" value={arrival} onChange={e => setArrival(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Notities</label>
            <input type="text" value={notes} onChange={e => setNotes(e.target.value)} className={inputClass} placeholder="Optioneel" />
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-x-6 gap-y-3 mb-4">
          <div className="min-w-0 flex-1 basis-72">
            <label className={labelClass} htmlFor="order-address">Verzendadres</label>
            <select
              id="order-address"
              value={addressId ?? ''}
              onChange={e => setAddressId(e.target.value ? parseInt(e.target.value, 10) : null)}
              className={inputClass}
            >
              <option value="">{addresses?.length === 0 ? 'Nog geen adressen, voeg ze toe bij Instellingen' : 'Geen verzendadres'}</option>
              {/* A removed address stays on the orders that already used it */}
              {addressId !== null && addresses && !addresses.some(a => a.id === addressId) && (
                <option value={addressId}>Verwijderd adres</option>
              )}
              {addresses?.map(a => (
                <option key={a.id} value={a.id}>{a.label} ({[a.city, a.country].join(', ')})</option>
              ))}
            </select>
          </div>
          <fieldset>
            <legend className={labelClass}>Verzenden via</legend>
            <div className="flex items-center gap-1">
              {SHIPPING_METHODS.map(m => (
                <label
                  key={m}
                  className={`flex items-center gap-1.5 text-[13px] px-3 py-2 rounded-lg border cursor-pointer transition-colors ${
                    methods.includes(m) ? 'bg-accent/10 border-accent/40 text-text-primary' : 'bg-surface-0 border-border-subtle text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <input type="checkbox" checked={methods.includes(m)} onChange={() => toggleMethod(m)} />
                  {SHIPPING_METHOD_LABELS[m]}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="text-[12px] text-text-tertiary pb-2">
            {methods.length > 1 ? 'Meerdere gekozen: de fabrikant krijgt de vraag om een prijsopgave per verzendwijze.' : 'Kies er meerdere voor een prijsopgave.'}
          </p>
        </div>

        <div className="space-y-2 mb-3">
          {lines.length === 0 && (
            <p className="text-[13px] text-text-tertiary px-1 py-2">
              Nog geen regels. Voeg producten toe met het plusje of de vinkjes in de lijst hieronder.
            </p>
          )}
          {lines.map(l => {
            const later = l.product_id === 'later'
            const style = later ? { dot: 'bg-warning', label: 'Later toewijzen' } : l.match ? MATCH_STYLES[l.match] : null
            const changed = !later && l.match && l.product_id !== '' && l.product_id !== l.suggested_product_id
            return (
              <div key={l.key} className="flex flex-wrap items-center gap-2 bg-surface-0 rounded-xl border border-border-subtle px-3 py-2">
                {style && (
                  <span className="flex items-center gap-1.5 w-28 shrink-0" title={style.label}>
                    <span className={`w-2 h-2 rounded-full ${changed ? 'bg-accent' : style.dot}`} />
                    <span className="text-[11px] text-text-tertiary">{changed ? 'Aangepast' : style.label}</span>
                  </span>
                )}
                {later && l.manualDescription ? (
                  <input
                    type="text"
                    value={l.supplier_description ?? ''}
                    onChange={e => updateLine(l.key, { supplier_description: e.target.value })}
                    className={`${fieldClass} min-w-0 flex-1 basis-48 ${l.supplier_description?.trim() ? '' : 'border-danger/50'}`}
                    placeholder="Omschrijving (bijv. Speed Rope PRO 3m groen)"
                  />
                ) : (l.supplier_code || l.supplier_description) && (
                  <span className="text-[12px] text-text-secondary min-w-0 flex-1 basis-48 truncate" title={`${l.supplier_code ?? ''} ${l.supplier_description ?? ''}`}>
                    {l.supplier_code && <span className="font-mono text-text-tertiary mr-1.5">{l.supplier_code}</span>}
                    {l.supplier_description}
                  </span>
                )}
                <select
                  value={l.product_id}
                  onChange={e => {
                    const v = e.target.value
                    updateLine(l.key, { product_id: v === '' || v === 'later' ? v : parseInt(v, 10) })
                  }}
                  className={`${fieldClass} min-w-0 flex-1 basis-56 ${l.product_id === '' ? 'border-danger/50' : ''}`}
                >
                  <option value="">Selecteer product...</option>
                  <option value="later">Later toewijzen (nog niet in WooCommerce)</option>
                  {sortedProducts.map(p => (
                    <option key={p.productId} value={p.productId}>{p.sku} — {p.name}</option>
                  ))}
                  {unpublished.length > 0 && (
                    <optgroup label="Niet gepubliceerd in WooCommerce">
                      {unpublished.map(p => (
                        <option key={p.productId} value={p.productId}>{p.sku} — {p.name}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <input
                  type="number"
                  min="1"
                  value={l.quantity}
                  onChange={e => updateLine(l.key, { quantity: e.target.value })}
                  className={`${fieldClass} w-24 shrink-0 ${l.product_id !== '' && !(parseInt(l.quantity, 10) >= 1) ? 'border-danger/50' : ''}`}
                  placeholder="Aantal"
                />
                <button
                  type="button"
                  onClick={() => setLines(prev => prev.filter(x => x.key !== l.key))}
                  className="text-[12px] font-medium px-2 py-1.5 rounded-lg text-danger hover:bg-danger/10 transition-all duration-150"
                  title="Regel verwijderen"
                >
                  ✕
                </button>
              </div>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setLines(prev => [...prev, emptyLine()])}
            className="text-[12px] font-medium px-3 py-1.5 rounded-lg bg-surface-2 border border-border-subtle text-text-secondary hover:text-text-primary hover:bg-surface-3 transition-all duration-150"
          >
            + Regel toevoegen
          </button>
          <div className="flex gap-2">
            {draft && (
              <button
                type="button"
                disabled={!canSave}
                onClick={() => setMailOpen(true)}
                title={canSave ? undefined : 'Vul eerst bij elke regel een product en aantal in'}
                className="text-[12px] font-medium px-4 py-2 rounded-lg bg-surface-2 border border-border-subtle text-text-primary hover:bg-surface-3 disabled:opacity-40 transition-all duration-150"
              >
                Mail fabrikant
              </button>
            )}
            <button
              type="submit"
              disabled={!canSave}
              className="text-[12px] font-medium px-4 py-2 rounded-lg bg-accent text-white hover:bg-accent-hover disabled:opacity-40 transition-all duration-150"
            >
              {draft ? (saving ? 'Plaatsen...' : 'Bestelling plaatsen') : (saving ? 'Opslaan...' : 'Opslaan')}
            </button>
            <button
              type="button"
              onClick={onCancel}
              className={draft
                ? 'text-[12px] font-medium px-3 py-2 rounded-lg text-danger hover:bg-danger/10 transition-all duration-150'
                : 'text-[12px] font-medium px-3 py-2 rounded-lg bg-surface-2 border border-border-subtle text-text-secondary hover:text-text-primary transition-all duration-150'}
            >
              {draft ? 'Concept verwijderen' : 'Annuleren'}
            </button>
          </div>
        </div>
      </form>

      {mailOpen && (
        <SupplierMailDialog
          order={buildPayload(filledLines)}
          // No autosave may land while the mail goes out and the draft is placed
          onSending={() => { placed.current = true; if (saveTimer.current) clearTimeout(saveTimer.current) }}
          onFailed={() => { placed.current = false }}
          onSent={onSaved}
          onClose={() => setMailOpen(false)}
        />
      )}
    </div>
  )
}
