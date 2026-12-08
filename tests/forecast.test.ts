import { describe, it, expect } from 'vitest'
import { eventMultiplier, dayString } from '@/lib/prediction'
import { arrivalDayIndex } from '@/lib/stock-status'

describe('eventMultiplier', () => {
  const parent = { expected_date: '2026-11-27', duration_days: 4, impact_percentage: 100 }
  const sub = { expected_date: '2026-11-28', duration_days: 1, impact_percentage: 200 }

  it('telt alleen dagen binnen het event', () => {
    expect(eventMultiplier('2026-11-26', [parent])).toBe(1)
    expect(eventMultiplier('2026-11-27', [parent])).toBe(2)
    expect(eventMultiplier('2026-11-30', [parent])).toBe(2)
    expect(eventMultiplier('2026-12-01', [parent])).toBe(1)
  })

  it('neemt bij overlap het sterkste event in plaats van op te tellen', () => {
    expect(eventMultiplier('2026-11-28', [parent, sub])).toBe(3)
  })

  it('negeert events zonder datum', () => {
    expect(eventMultiplier('2026-11-28', [{ expected_date: null, duration_days: 7, impact_percentage: 100 }])).toBe(1)
  })
})

describe('arrivalDayIndex', () => {
  const now = new Date(2026, 11, 8, 19, 30) // 8 dec, 's avonds lokale tijd

  it('telt een levering van vandaag mee op dag 0', () => {
    expect(arrivalDayIndex('2026-12-08', now)).toBe(0)
  })

  it('telt een te late, nog niet ontvangen levering mee op dag 0', () => {
    expect(arrivalDayIndex('2026-11-30', now)).toBe(0)
  })

  it('rekent toekomstige leveringen in hele dagen', () => {
    expect(arrivalDayIndex('2026-12-09', now)).toBe(1)
    expect(arrivalDayIndex('2027-01-07', now)).toBe(30)
  })

  it('dayString gebruikt de lokale kalenderdag', () => {
    expect(dayString(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05')
  })
})
