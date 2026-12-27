import { describe, expect, it } from 'vitest'
import { dueReminder, nextSlotAfter } from './reminders'
import type { Reminder } from '@/db/types'

const water: Reminder = {
  id: 'r',
  title: 'Drink water',
  message: '',
  emoji: '💧',
  kind: 'interval',
  intervalMinutes: 60,
  startTime: '08:00',
  endTime: '21:00',
  days: [],
  enabled: true,
  createdAt: '',
  updatedAt: '',
}
const at = (h: number, m = 0, d = 9) => new Date(2026, 10, d, h, m)

describe('reminder scheduling', () => {
  it('fires at an interval slot, once', () => {
    const due = dueReminder(water, at(10, 2))
    expect(due?.slot.getHours()).toBe(10)
    expect(dueReminder({ ...water, lastFiredSlot: due!.slot.toISOString() }, at(10, 3))).toBeNull()
  })
  it('does not fire outside the active window', () => {
    expect(dueReminder(water, at(7, 30))).toBeNull()
    expect(dueReminder(water, at(23, 0))).toBeNull()
  })
  it('skips stale slots instead of spamming after a long absence', () => {
    expect(dueReminder(water, at(10, 30))).toBeNull()
  })
  it('respects weekdays', () => {
    const weekdays = { ...water, days: [1, 2, 3, 4, 5] }
    expect(dueReminder(weekdays, at(10, 1, 8))).toBeNull() // Sunday
    expect(dueReminder(weekdays, at(10, 1, 9))).not.toBeNull() // Monday
  })
  it('fixed-time reminders and next slot', () => {
    const shoes: Reminder = { ...water, kind: 'times', times: ['07:00', '17:30'] }
    expect(dueReminder(shoes, at(7, 5))?.slot.getHours()).toBe(7)
    expect(nextSlotAfter(shoes, at(8, 0))?.getHours()).toBe(17)
    expect(nextSlotAfter(shoes, at(18, 0))?.getDate()).toBe(10)
  })
  it('snooze delays and then fires', () => {
    const snoozed = {
      ...water,
      lastFiredSlot: at(10).toISOString(),
      snoozedUntil: at(10, 15).toISOString(),
    }
    expect(dueReminder(snoozed, at(10, 10))).toBeNull()
    expect(dueReminder(snoozed, at(10, 16))?.snooze).toBe(true)
  })
  it('disabled reminders never fire', () => {
    expect(dueReminder({ ...water, enabled: false }, at(10, 1))).toBeNull()
  })
})

describe('nothing missed', () => {
  const base = {
    id: 'r',
    title: 'Pay rent',
    message: '',
    emoji: '🏠',
    kind: 'times' as const,
    times: ['08:00'],
    days: [],
    enabled: true,
    createdAt: '',
    updatedAt: '',
    link: { type: 'task' as const, id: 't' },
  }
  it('important linked items get one follow-up an hour later', async () => {
    const { followUpAfterFiring } = await import('./reminders')
    const at = new Date(2027, 0, 1, 8, 0)
    expect(followUpAfterFiring({ ...base, priority: 'high' }, at, false)).toBe(
      new Date(2027, 0, 1, 9, 0).toISOString(),
    )
    expect(followUpAfterFiring({ ...base, priority: 'high' }, at, true)).toBeNull() // only once
    expect(followUpAfterFiring({ ...base, priority: 'normal' }, at, false)).toBeNull()
    expect(
      followUpAfterFiring({ ...base, priority: 'high', link: undefined }, at, false),
    ).toBeNull()
  })
  it('finds an alert from earlier today that never rang', async () => {
    const { missedToday } = await import('./reminders')
    const noon = new Date(2027, 0, 1, 12, 0)
    expect(missedToday(base, noon)?.getHours()).toBe(8)
    expect(
      missedToday({ ...base, lastFiredSlot: new Date(2027, 0, 1, 8, 0).toISOString() }, noon),
    ).toBeNull()
    expect(missedToday(base, new Date(2027, 0, 1, 8, 5))).toBeNull() // normal path still rings it
    expect(missedToday(base, new Date(2027, 0, 1, 7, 0))).toBeNull() // not yet today
    expect(missedToday({ ...base, link: undefined }, noon)).toBeNull() // plain nudges aren't replayed
  })
})
