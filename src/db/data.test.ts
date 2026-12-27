import { beforeEach, describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { DayNestDB, db } from './db'
import { saveHabit, saveTask, toggleHabit, toggleTask } from './actions'
import { saveEvent, saveGoal, saveProfile, saveReminder } from './actions'
import { buildBackup, importBackup, validateBackup } from '@/lib/backup'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('tasks', () => {
  it('completing a recurring task only completes that occurrence', async () => {
    const t = await saveTask({
      title: 'Lay out clothes',
      priority: 'normal',
      category: 'Home',
      status: 'open',
      dueDate: '2026-11-01',
      recurrenceRule: { type: 'daily' },
    })
    await toggleTask(t, '2026-11-08')
    const occ = await db.taskOccurrences.toArray()
    expect(occ.map((o) => o.localDate)).toEqual(['2026-11-08'])
    expect((await db.tasks.get(t.id))!.status).toBe('open')
    await toggleTask(t, '2026-11-08') // reopen
    expect(await db.taskOccurrences.count()).toBe(0)
  })
  it('one-off tasks complete and reopen', async () => {
    const t = await saveTask({
      title: 'Pay bill',
      priority: 'high',
      category: 'Home',
      status: 'open',
      dueDate: '2026-11-08',
    })
    await toggleTask(t)
    expect((await db.tasks.get(t.id))!.status).toBe('done')
    await toggleTask((await db.tasks.get(t.id))!)
    expect((await db.tasks.get(t.id))!.status).toBe('open')
  })
})

describe('habits', () => {
  it('stores one entry per habit per date, and editing keeps history', async () => {
    const h = await saveHabit({ title: 'Walk', emoji: '🚶', scheduleDays: [], status: 'active' })
    await toggleHabit(h.id, '2026-11-07')
    await toggleHabit(h.id, '2026-11-08')
    await expect(
      db.habitEntries.add({ id: 'dupe', habitId: h.id, localDate: '2026-11-08', completedAt: '' }),
    ).rejects.toThrow()
    await saveHabit({ ...h, title: 'Evening walk', scheduleDays: [1, 3, 5] })
    const entries = await db.habitEntries.where('habitId').equals(h.id).toArray()
    expect(entries.map((e) => e.localDate).sort()).toEqual(['2026-11-07', '2026-11-08'])
  })
})

describe('backup validation', () => {
  it('rejects corrupt JSON', () => {
    const r = validateBackup('{"format": "daynest-backup", "tables": {')
    expect(r.ok).toBe(false)
  })
  it('rejects non-DayNest files and newer versions', () => {
    expect(validateBackup('{"hello":"world"}').ok).toBe(false)
    expect(
      validateBackup(
        JSON.stringify({
          format: 'daynest-backup',
          formatVersion: 99,
          schemaVersion: 1,
          tables: {},
        }),
      ).ok,
    ).toBe(false)
  })
  it('rejects an empty backup', () => {
    const r = validateBackup(
      JSON.stringify({
        format: 'daynest-backup',
        formatVersion: 1,
        schemaVersion: 1,
        tables: { tasks: [] },
      }),
    )
    expect(r.ok).toBe(false)
  })
  it('skips duplicate ids and duplicate habit check-ins with warnings', () => {
    const r = validateBackup(
      JSON.stringify({
        format: 'daynest-backup',
        formatVersion: 1,
        schemaVersion: 1,
        exportedAt: '',
        appVersion: 't',
        tables: {
          tasks: [
            { id: 'a', title: 'x' },
            { id: 'a', title: 'y' },
          ],
          habitEntries: [
            { id: '1', habitId: 'h', localDate: '2026-11-08' },
            { id: '2', habitId: 'h', localDate: '2026-11-08' },
          ],
        },
      }),
    )
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.summary.tasks).toBe(1)
      expect(r.summary.habitEntries).toBe(1)
      // two duplicate warnings + "older version, will be upgraded"
      expect(r.warnings.length).toBe(3)
    }
  })
  it('upgrades v1 backups: one person per to-do/event becomes a list of people', () => {
    const r = validateBackup(
      JSON.stringify({
        format: 'daynest-backup',
        formatVersion: 1,
        schemaVersion: 1,
        exportedAt: '',
        appVersion: 't',
        tables: {
          tasks: [
            { id: 'a', title: 'x', profileId: 'mia' },
            { id: 'b', title: 'y', profileId: null },
          ],
          events: [{ id: 'e', title: 'Birthday', profileId: 'amma' }],
        },
      }),
    )
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.backup.tables.tasks).toEqual([
        { id: 'a', title: 'x', profileIds: ['mia'] },
        { id: 'b', title: 'y', profileIds: [] },
      ])
      expect(r.backup.tables.events).toEqual([{ id: 'e', title: 'Birthday', profileIds: ['amma'] }])
    }
  })
  it('accepts older schema versions with a warning', () => {
    const r = validateBackup(
      JSON.stringify({
        format: 'daynest-backup',
        formatVersion: 1,
        schemaVersion: 0,
        tables: { tasks: [{ id: 'a' }] },
      }),
    )
    expect(r.ok && r.warnings.some((w) => w.includes('older'))).toBe(true)
  })
})

describe('export / import', () => {
  it('round-trips all records into a fresh database', async () => {
    const me = await saveProfile({ name: 'Test', avatar: 'T', color: '#eee', isPrimary: true })
    const goal = await saveGoal({
      title: 'Calm mornings',
      horizon: 'month',
      status: 'active',
      profileId: me.id,
    })
    const t = await saveTask({
      title: 'Lay out clothes',
      priority: 'normal',
      category: 'Home',
      status: 'open',
      dueDate: '2026-11-01',
      recurrenceRule: { type: 'daily' },
      goalId: goal.id,
    })
    await toggleTask(t, '2026-11-08')
    const h = await saveHabit({
      title: 'Read',
      emoji: '📖',
      scheduleDays: [],
      status: 'active',
      profileId: me.id,
    })
    await toggleHabit(h.id, '2026-11-08')
    await saveEvent({ title: 'Dentist', localDate: '2026-11-12', type: 'appointment' })
    await saveReminder({
      title: 'Drink water',
      message: 'Sip',
      emoji: '💧',
      kind: 'interval',
      intervalMinutes: 60,
      startTime: '08:00',
      endTime: '20:00',
      days: [],
      enabled: true,
    })
    const before = await buildBackup()
    const text = JSON.stringify(before)
    await db.delete()
    await db.open()
    const r = validateBackup(text)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    await importBackup(r.backup, 'replace')
    const after = await buildBackup()
    for (const k of Object.keys(before.tables) as (keyof typeof before.tables)[]) {
      expect(after.tables[k]?.length, k).toBe(before.tables[k]?.length)
    }
  })
  it('merge keeps existing records and adds new ones', async () => {
    await saveTask({
      id: 'keep',
      title: 'Existing',
      priority: 'normal',
      category: 'Home',
      status: 'open',
    })
    const r = validateBackup(
      JSON.stringify({
        format: 'daynest-backup',
        formatVersion: 1,
        schemaVersion: 1,
        tables: {
          tasks: [
            {
              id: 'new',
              title: 'From backup',
              priority: 'normal',
              category: 'Home',
              status: 'open',
            },
          ],
        },
      }),
    )
    if (!r.ok) throw new Error('invalid')
    await importBackup(r.backup, 'merge')
    expect((await db.tasks.toArray()).map((t) => t.id).sort()).toEqual(['keep', 'new'])
  })
  it('replace drops old records as deletions (so the family copy drops them too) and keeps this phone’s settings', async () => {
    await saveTask({
      id: 'old',
      title: 'Old',
      priority: 'normal',
      category: 'Home',
      status: 'open',
    })
    await saveTask({
      id: 'both',
      title: 'Was here',
      priority: 'normal',
      category: 'Home',
      status: 'open',
    })
    await db.tombstones.put({
      id: 'tasks:back',
      table: 'tasks',
      recordId: 'back',
      deletedAt: '2026-01-01T00:00:00Z',
    })
    await db.settings.bulkPut([
      { key: 'cloudSheetId', value: 'sheet1', updatedAt: '' },
      { key: 'onboarded', value: true, updatedAt: '' },
      { key: 'meProfileId', value: 'gone-person', updatedAt: '' },
      { key: 'quietHours', value: { on: true }, updatedAt: '' },
    ])
    const r = validateBackup(
      JSON.stringify({
        format: 'daynest-backup',
        formatVersion: 1,
        schemaVersion: 3,
        tables: {
          profiles: [
            { id: 'p1', name: 'Me', avatar: 'M', color: '#eee', isPrimary: true },
            { id: 'p2', name: 'Mom', avatar: 'M', color: '#eee' },
          ],
          tasks: [
            {
              id: 'both',
              title: 'From plan',
              priority: 'normal',
              category: 'Home',
              status: 'open',
            },
            {
              id: 'back',
              title: 'Back again',
              priority: 'normal',
              category: 'Home',
              status: 'open',
            },
          ],
        },
      }),
    )
    if (!r.ok) throw new Error('invalid')
    await importBackup(r.backup, 'replace')
    expect((await db.tasks.toArray()).map((t) => t.title).sort()).toEqual([
      'Back again',
      'From plan',
    ])
    await new Promise((ok) => setTimeout(ok, 30)) // tombstones are written after the commit
    const stones = (await db.tombstones.toArray()).map((t) => t.id)
    expect(stones).toContain('tasks:old') // the old to-do leaves the family copy too
    expect(stones).not.toContain('tasks:back') // what the plan brings back stays
    expect(stones).not.toContain('tasks:both')
    // this phone's own settings stay: Google link and finished setup; shared ones are replaced
    expect((await db.settings.get('cloudSheetId'))?.value).toBe('sheet1')
    expect((await db.settings.get('onboarded'))?.value).toBe(true)
    expect(await db.settings.get('quietHours')).toBeUndefined()
    // "Me" pointed at someone no longer there: forgotten, and the phone asks who it is
    expect(await db.settings.get('meProfileId')).toBeUndefined()
    expect((await db.settings.get('askWhoAmI'))?.value).toBe(true)
  })
  it('an interrupted import leaves existing data untouched', async () => {
    await saveTask({
      id: 'keep',
      title: 'Existing',
      priority: 'normal',
      category: 'Home',
      status: 'open',
    })
    const r = validateBackup(
      JSON.stringify({
        format: 'daynest-backup',
        formatVersion: 1,
        schemaVersion: 1,
        tables: {
          tasks: [{ id: 'new', title: 'x' }],
          habitEntries: [{ id: 'e1', habitId: 'h', localDate: '2026-11-08' }],
        },
      }),
    )
    if (!r.ok) throw new Error('invalid')
    // Corrupt a later row so the write fails mid-transaction, after tables were cleared
    ;(r.backup.tables.habitEntries as Record<string, unknown>[])[0].id = { not: 'a valid key' }
    await expect(importBackup(r.backup, 'replace')).rejects.toBeTruthy()
    expect((await db.tasks.toArray()).map((t) => t.id)).toEqual(['keep'])
  })
})

describe('schema upgrade v1 → v2', () => {
  it('turns each to-do/event person into a list of people, keeping everything else', async () => {
    const name = 'daynest-upgrade-test'
    const old = new Dexie(name)
    old.version(1).stores({
      tasks: 'id, dueDate, status, profileId, goalId, category, archivedAt',
      events: 'id, localDate, profileId, type',
    })
    await old.open()
    await old.table('tasks').bulkPut([
      { id: 't1', title: 'For Mia', profileId: 'mia', status: 'open' },
      { id: 't2', title: 'For nobody', profileId: null, status: 'open' },
    ])
    await old
      .table('events')
      .put({ id: 'e1', title: 'Birthday', profileId: 'amma', type: 'birthday' })
    old.close()

    const upgraded = new DayNestDB(name)
    await upgraded.open()
    expect(await upgraded.tasks.get('t1')).toEqual({
      id: 't1',
      title: 'For Mia',
      profileIds: ['mia'],
      status: 'open',
    })
    expect((await upgraded.tasks.get('t2'))?.profileIds).toEqual([])
    expect((await upgraded.events.get('e1'))?.profileIds).toEqual(['amma'])
    // the new multi-person index works
    expect((await upgraded.tasks.where('profileIds').equals('mia').toArray()).length).toBe(1)
    upgraded.close()
    await Dexie.delete(name)
  })
})
