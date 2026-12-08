'use client'

import { useEffect, useMemo, useRef, useState, use } from 'react'
import Nav from '@/components/Nav'
import OrderForm, { type OrderFormHandle } from '@/components/OrderForm'
import { apiFetch } from '@/lib/api'
import { toggleWithRange } from '@/lib/range-select'
import type { Order } from '@/lib/order-types'

interface ProductStatus {
  productId: number
  sku: string
  name: string
  currentStock: number
  daysUntilEmpty: number
  status: 'order_now' | 'soon' | 'on_track'
  pendingOrderQty: number
}

interface OrderListProduct {
  productId: number
  toOrder: number
}

interface Row extends ProductStatus {
  display: keyof typeof STATUS_STYLES
  toOrder: number
}

const STATUS_STYLES = {
  order_now: { cls: 'bg-danger/10 text-danger border-danger/20', label: 'Bestel nu', rank: 0 },
  soon: { cls: 'bg-warning/10 text-warning border-warning/20', label: 'Binnenkort', rank: 1 },
  ordered: { cls: 'bg-accent/10 text-accent border-accent/20', label: 'Besteld', rank: 2 },
  on_track: { cls: 'bg-success/10 text-success border-success/20', label: 'Op schema', rank: 3 },
}

const formatNumber = (n: number) => n.toLocaleString('nl-NL')

export default function OrderPage({ params }: { params: Promise<{ id: string; orderId: string }> }) {
  const { id, orderId } = use(params)
  const supplierId = parseInt(id, 10)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [order, setOrder] = useState<Order | null>(null)
  const [supplierName, setSupplierName] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [quantities, setQuantities] = useState<Record<number, string>>({})
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [anchor, setAnchor] = useState<number | null>(null)
  const [inOrder, setInOrder] = useState<Set<number>>(new Set())
  const [toast, setToast] = useState('')
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const form = useRef<OrderFormHandle>(null)

  useEffect(() => {
    Promise.all([
      apiFetch(`/api/orders?id=${orderId}`).then(r => r.json()),
      apiFetch(`/api/suppliers?id=${id}`).then(r => r.json()),
      apiFetch(`/api/products?supplier_id=${id}`).then(r => r.json()),
      apiFetch(`/api/order-list?supplier_id=${id}`).then(r => r.json()),
    ]).then(([orderData, supplierData, statusData, listData]) => {
      if (orderData.error) { setError(orderData.error); return }
      setOrder(orderData as Order)
      setSupplierName(supplierData.name || '')

      const advice = new Map<number, OrderListProduct>((listData.products || []).map((p: OrderListProduct) => [p.productId, p]))
      const merged: Row[] = (Array.isArray(statusData) ? statusData as ProductStatus[] : []).map(p => ({
        ...p,
        display: p.status === 'order_now' && p.pendingOrderQty > 0 ? 'ordered' : p.status,
        toOrder: advice.get(p.productId)?.toOrder ?? 0,
      }))
      // Most urgent first: status, then how soon it runs out, then how much is needed
      merged.sort((a, b) =>
        STATUS_STYLES[a.display].rank - STATUS_STYLES[b.display].rank ||
        a.daysUntilEmpty - b.daysUntilEmpty ||
        b.toOrder - a.toOrder)
      setRows(merged)
      setQuantities(Object.fromEntries(merged.map(r => [r.productId, r.toOrder > 0 ? String(r.toOrder) : ''])))
    }).catch(() => setError('Laden mislukt')).finally(() => setLoading(false))
  }, [id, orderId])

  const selectable = useMemo(() => rows.filter(r => !inOrder.has(r.productId)).map(r => r.productId), [rows, inOrder])
  // Products that went into the order can't stay selected
  const selection = useMemo(() => new Set([...selected].filter(pid => !inOrder.has(pid))), [selected, inOrder])
  const allSelected = selectable.length > 0 && selectable.every(pid => selection.has(pid))

  function showToast(text: string) {
    setToast(text)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 2500)
  }

  function add(productIds: number[]) {
    const items = productIds.map(pid => ({ productId: pid, quantity: parseInt(quantities[pid] || '', 10) || null }))
    form.current?.addProducts(items)
    setSelected(prev => new Set([...prev].filter(pid => !productIds.includes(pid))))
    showToast(productIds.length === 1 ? '1 product toegevoegd aan de bestelling' : `${productIds.length} producten toegevoegd aan de bestelling`)
  }

  function onCheck(productId: number, shift: boolean) {
    setSelected(prev => toggleWithRange(selectable, new Set([...prev].filter(pid => !inOrder.has(pid))), productId, anchor, shift))
    setAnchor(productId)
  }

  async function deleteDraft() {
    if (!confirm('Concept verwijderen? De regels gaan verloren.')) return
    const res = await apiFetch('/api/orders', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: parseInt(orderId, 10) }),
    })
    if (!res.ok) { alert('Verwijderen mislukt'); return }
    window.location.href = `/suppliers/${id}`
  }

  const back = <a href={`/suppliers/${id}`} className="text-accent hover:text-accent-hover text-[12px] mb-2 inline-block">&larr; {supplierName || 'Fabrikant'}</a>

  return (
    <div className="min-h-screen">
      <Nav />

      <main className="max-w-[1100px] mx-auto px-6 py-6 pb-28">
        {loading ? (
          <div className="space-y-3">
            <div className="skeleton h-6 w-48 mb-2" />
            <div className="skeleton h-40 w-full" />
          </div>
        ) : error || !order ? (
          <div className="bg-surface-1 rounded-2xl border border-border-subtle p-16 text-center">
            <p className="text-text-primary text-[14px] font-semibold mb-1">{error || 'Bestelling niet gevonden'}</p>
            <a href={`/suppliers/${id}`} className="text-accent hover:text-accent-hover text-[13px]">Terug naar de fabrikant</a>
          </div>
        ) : order.status !== 'draft' ? (
          <div className="bg-surface-1 rounded-2xl border border-border-subtle p-16 text-center">
            <p className="text-text-primary text-[14px] font-semibold mb-1">Bestelling #{order.id} is al geplaatst</p>
            <a href={`/suppliers/${id}`} className="text-accent hover:text-accent-hover text-[13px]">Bekijk hem bij de fabrikant</a>
          </div>
        ) : (
          <>
            <div className="mb-4">
              {back}
              <h1 className="text-[18px] font-semibold text-text-primary">Bestelling registreren{supplierName && ` — ${supplierName}`}</h1>
            </div>

            <OrderForm
              ref={form}
              draft
              supplierId={supplierId}
              products={rows}
              order={order}
              onLinesChange={ids => setInOrder(new Set(ids))}
              onSaved={() => { window.location.href = `/suppliers/${id}` }}
              onCancel={deleteDraft}
            />

            <div className="flex items-end justify-between mb-2 mt-6">
              <div>
                <h2 className="text-[14px] font-semibold text-text-primary">Producten van {supplierName || 'deze fabrikant'}</h2>
                <p className="text-[12px] text-text-tertiary mt-0.5">
                  Meest urgent bovenaan. Het aantal is het advies uit de bestellijst; pas het aan voordat je toevoegt. Shift+klik op een vinkje selecteert een hele reeks.
                </p>
              </div>
            </div>

            {rows.length === 0 ? (
              <div className="bg-surface-1 rounded-2xl border border-border-subtle p-12 text-center">
                <p className="text-text-tertiary text-[13px]">Geen producten gekoppeld aan deze fabrikant.</p>
              </div>
            ) : (
              <div className="bg-surface-1 rounded-2xl border border-border-subtle overflow-hidden">
                <div className="flex items-center gap-3 px-3 py-2 border-b border-border-subtle text-[11px] text-text-tertiary font-semibold uppercase tracking-wider">
                  <label className="w-6 flex justify-center cursor-pointer">
                    <input
                      type="checkbox"
                      aria-label="Alles selecteren"
                      checked={allSelected}
                      disabled={selectable.length === 0}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(selectable))}
                      className="w-4 h-4 accent-accent cursor-pointer"
                    />
                  </label>
                  <span className="w-24">Status</span>
                  <span className="w-24">SKU</span>
                  <span className="flex-1">Naam</span>
                  <span className="w-16 text-right">Voorraad</span>
                  <span className="w-16 text-right">Onderweg</span>
                  <span className="w-16 text-right">Leeg over</span>
                  <span className="w-16 text-right">Advies</span>
                  <span className="w-20 text-right">Aantal</span>
                  <span className="w-8" />
                </div>
                {rows.map(r => {
                  const added = inOrder.has(r.productId)
                  const checked = selection.has(r.productId)
                  const style = STATUS_STYLES[r.display]
                  return (
                    <div
                      key={r.productId}
                      className={`flex items-center gap-3 px-3 py-2 border-b border-border-subtle last:border-b-0 transition-colors ${
                        checked ? 'bg-accent/5' : added ? 'bg-surface-0/60' : 'hover:bg-surface-hover'
                      }`}
                    >
                      <label
                        className="w-6 flex justify-center cursor-pointer select-none"
                        onMouseDown={e => { if (e.shiftKey) e.preventDefault() }}
                      >
                        <input
                          type="checkbox"
                          aria-label={`${r.name} selecteren`}
                          checked={checked}
                          disabled={added}
                          onChange={() => {}}
                          onClick={e => onCheck(r.productId, e.shiftKey)}
                          className="w-4 h-4 accent-accent cursor-pointer disabled:cursor-default"
                        />
                      </label>
                      <span className="w-24 shrink-0">
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg border ${style.cls}`}>{style.label}</span>
                      </span>
                      <span className="w-24 shrink-0 text-text-tertiary font-mono text-[11px] truncate">{r.sku}</span>
                      <span className={`flex-1 min-w-0 text-[13px] truncate ${added ? 'text-text-tertiary' : 'text-text-primary'}`} title={r.name}>{r.name}</span>
                      <span className="w-16 text-right text-[13px] tabular-nums text-text-secondary">{formatNumber(r.currentStock)}</span>
                      <span className="w-16 text-right text-[13px] tabular-nums text-text-tertiary">{r.pendingOrderQty > 0 ? formatNumber(r.pendingOrderQty) : '—'}</span>
                      <span className="w-16 text-right text-[13px] tabular-nums text-text-secondary">{r.daysUntilEmpty}d</span>
                      <span className={`w-16 text-right text-[13px] tabular-nums font-semibold ${r.toOrder > 0 ? 'text-danger' : 'text-text-tertiary'}`}>
                        {r.toOrder > 0 ? formatNumber(r.toOrder) : '—'}
                      </span>
                      <span className="w-20 shrink-0">
                        <input
                          type="number"
                          min="1"
                          aria-label={`Aantal ${r.name}`}
                          value={quantities[r.productId] ?? ''}
                          disabled={added}
                          onChange={e => setQuantities(q => ({ ...q, [r.productId]: e.target.value }))}
                          className="w-full text-[13px] px-2 py-1 rounded-lg bg-surface-0 border border-border-subtle text-text-primary text-right tabular-nums disabled:opacity-50"
                          placeholder="—"
                        />
                      </span>
                      <span className="w-8 shrink-0 flex justify-center">
                        {added ? (
                          <span className="text-success text-[14px]" title="Staat in de bestelling" aria-label="Staat in de bestelling">✓</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => add([r.productId])}
                            className="w-7 h-7 rounded-lg bg-surface-2 border border-border-subtle text-text-secondary hover:bg-accent hover:text-white hover:border-accent text-[16px] leading-none transition-all duration-150"
                            title="Toevoegen aan bestelling"
                            aria-label={`${r.name} toevoegen aan bestelling`}
                          >
                            +
                          </button>
                        )}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </main>

      {/* Floating actions: add the selection, or confirm what was just added */}
      {(selection.size > 0 || toast) && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 animate-row">
          {selection.size > 0 ? (
            <>
              <button
                onClick={() => add(rows.filter(r => selection.has(r.productId)).map(r => r.productId))}
                className="text-[13px] font-semibold px-5 py-3 rounded-xl bg-accent text-white hover:bg-accent-hover shadow-lg shadow-accent/25 transition-all duration-150"
              >
                Toevoegen aan bestelling ({selection.size})
              </button>
              <button
                onClick={() => setSelected(new Set())}
                className="text-[12px] font-medium px-3 py-3 rounded-xl bg-surface-1 border border-border-subtle text-text-secondary hover:text-text-primary shadow-lg transition-all duration-150"
              >
                Deselecteren
              </button>
            </>
          ) : (
            <span className="text-[13px] font-medium px-4 py-2.5 rounded-xl bg-text-primary text-white shadow-lg" role="status">{toast}</span>
          )}
        </div>
      )}
    </div>
  )
}
