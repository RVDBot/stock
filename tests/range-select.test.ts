import { describe, it, expect } from 'vitest'
import { toggleWithRange } from '@/lib/range-select'

const order = [5, 3, 8, 1, 9]
const sorted = (s: Set<number>) => [...s].sort((a, b) => a - b)

describe('toggleWithRange', () => {
  it('vinkt één rij aan en uit zonder shift', () => {
    const a = toggleWithRange(order, new Set(), 8, null, false)
    expect(sorted(a)).toEqual([8])
    expect(sorted(toggleWithRange(order, a, 8, 8, false))).toEqual([])
  })

  it('selecteert met shift de hele reeks tussen de vorige klik en deze, in weergavevolgorde', () => {
    const a = toggleWithRange(order, new Set(), 3, null, false)
    expect(sorted(toggleWithRange(order, a, 9, 3, true))).toEqual([1, 3, 8, 9])
  })

  it('werkt ook omhoog', () => {
    const a = toggleWithRange(order, new Set(), 1, null, false)
    expect(sorted(toggleWithRange(order, a, 5, 1, true))).toEqual([1, 3, 5, 8])
  })

  it('vinkt met shift een reeks uit als de aangeklikte rij al aan stond', () => {
    const all = new Set(order)
    expect(sorted(toggleWithRange(order, all, 8, 5, true))).toEqual([1, 9])
  })

  it('valt terug op één rij als het anker niet (meer) in de lijst staat', () => {
    expect(sorted(toggleWithRange(order, new Set(), 9, 42, true))).toEqual([9])
  })
})
