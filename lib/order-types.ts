// Shared order types — safe to import from client components

// draft = being put together, saved automatically; it counts nowhere until placed
export type PlacedStatus = 'ordered' | 'shipped' | 'received'
export type OrderStatus = 'draft' | PlacedStatus
export const ORDER_STATUSES: PlacedStatus[] = ['ordered', 'shipped', 'received']
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  draft: 'Concept',
  ordered: 'Besteld',
  shipped: 'Verzonden',
  received: 'Ontvangen',
}

// How the supplier ships; ticking more than one asks the supplier to quote each
export type ShippingMethod = 'air' | 'sea' | 'rail'
export const SHIPPING_METHODS: ShippingMethod[] = ['air', 'sea', 'rail']
export const SHIPPING_METHOD_LABELS: Record<ShippingMethod, string> = { air: 'Lucht', sea: 'Zee', rail: 'Trein' }

export interface ShippingAddress {
  id: number
  label: string
  company: string | null
  contact_name: string | null
  street: string
  postal_code: string | null
  city: string
  country: string
  phone: string | null
  is_default: boolean
}

export type MatchKind = 'memory' | 'confident' | 'uncertain' | 'none'

export interface OrderLine {
  id: number
  product_id: number | null // null = nog niet toegewezen (product bestaat nog niet in WooCommerce)
  sku: string | null
  name: string | null
  quantity: number
  supplier_code: string | null
  supplier_description: string | null
}

export interface Order {
  id: number
  supplier_id: number
  order_date: string
  supplier_ref: string | null
  expected_arrival: string | null
  status: OrderStatus
  notes: string | null
  shipping_address_id: number | null
  shipping_methods: ShippingMethod[]
  created_at: string
  lines: OrderLine[]
}

export interface OrderLineInput {
  product_id: number | null
  quantity: number
  supplier_code?: string | null
  supplier_description?: string | null
  remember?: boolean
}

export interface OrderInput {
  supplier_id: number
  order_date: string
  supplier_ref?: string | null
  expected_arrival?: string | null
  notes?: string | null
  shipping_address_id?: number | null
  shipping_methods?: ShippingMethod[]
  lines: OrderLineInput[]
}

export interface ImportedLine {
  supplier_code: string | null
  supplier_description: string
  quantity: number
  product_id: number | null
  match: MatchKind
}

export interface ImportResult {
  order_date: string | null
  supplier_ref: string | null
  lines: ImportedLine[]
  truncated: boolean
}

export interface FulfilmentMailLine {
  sku: string | null
  name: string
  variant: string | null
  barcode: string | null
  hs_code: string | null
  country_of_origin: string | null
  quantity: number
  is_new: boolean
}

export interface FulfilmentMail {
  subject: string
  html: string
  text: string
  missing_barcodes: string[]
}
