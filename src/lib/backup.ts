import { DATA_TABLES, SCHEMA_VERSION, db, upgradeRecord, type DataTableName } from '@/db/db'
import { nowIso, todayLocal } from './date'
import { uuid } from './id'
import { SETTING_ONBOARDED } from '@/db/keys'
import { ASK_WHO_KEY, ME_KEY } from './me'

export const BACKUP_FORMAT = 'daynest-backup'
export const BACKUP_FORMAT_VERSION = 1

export interface BackupFile {
  format: typeof BACKUP_FORMAT
  formatVersion: number
  schemaVersion: number
  appVersion: string
  exportedAt: string
  tables: Partial<Record<DataTableName, unknown[]>>
}

export interface BackupSummary {
  profiles: number
  tasks: number
  taskOccurrences: number
  habits: number
  habitEntries: number
  events: number
  goals: number
  reminders: number
  wellnessSessions: number
  settings: number
}

export type ValidationResult =
  | { ok: true; backup: BackupFile; summary: BackupSummary; warnings: string[] }
  | { ok: false; error: string }

export const KEY_FIELD: Record<DataTableName, string> = {
  profiles: 'id',
  tasks: 'id',
  taskOccurrences: 'id',
  habits: 'id',
  habitEntries: 'id',
  events: 'id',
  goals: 'id',
  reminders: 'id',
  wellnessSessions: 'id',
  settings: 'key',
}

/** Settings that must never travel between devices (e.g. folder handles). */
export const LOCAL_ONLY_SETTINGS = new Set([
  'cloudSheetId',
  'cloudKeyCode',
  'cloudLastSync',
  'cloudError',
  'cloudPaused',
  'meProfileId',
  'ringFor',
  'askWhoAmI',
  'backupFolderHandle',
  'pushEnabled',
  'pushDevice',
  'pushHash',
  'pushLastSync',
])

export async function buildBackup(): Promise<BackupFile> {
  const tables: BackupFile['tables'] = {}
  await db.transaction(
    'r',
    DATA_TABLES.map((t) => db.table(t)),
    async () => {
      for (const name of DATA_TABLES) {
        let rows = await db.table(name).toArray()
        if (name === 'settings')
          rows = rows.filter((r: { key: string }) => !LOCAL_ONLY_SETTINGS.has(r.key))
        tables[name] = rows
      }
    },
  )
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    appVersion: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev',
    exportedAt: nowIso(),
    tables,
  }
}

export function backupFilename(date = todayLocal()): string {
  const t = new Date()
  const hhmm = `${String(t.getHours()).padStart(2, '0')}${String(t.getMinutes()).padStart(2, '0')}`
  return `daynest-backup-${date}-${hhmm}.json`
}

export function summarize(tables: BackupFile['tables']): BackupSummary {
  const n = (k: DataTableName) => tables[k]?.length ?? 0
  return {
    profiles: n('profiles'),
    tasks: n('tasks'),
    taskOccurrences: n('taskOccurrences'),
    habits: n('habits'),
    habitEntries: n('habitEntries'),
    events: n('events'),
    goals: n('goals'),
    reminders: n('reminders'),
    wellnessSessions: n('wellnessSessions'),
    settings: n('settings'),
  }
}

/** Validate an untrusted backup string *before* touching the database. */
export function validateBackup(text: string): ValidationResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: 'This file is not valid JSON. It may be corrupted or incomplete.' }
  }
  if (!parsed || typeof parsed !== 'object') return { ok: false, error: 'Backup file is empty.' }
  const b = parsed as Partial<BackupFile>
  if (b.format !== BACKUP_FORMAT) return { ok: false, error: 'This is not a DayNest backup file.' }
  if (typeof b.formatVersion !== 'number' || b.formatVersion > BACKUP_FORMAT_VERSION)
    return {
      ok: false,
      error: 'This backup was made by a newer version of DayNest. Please update the app first.',
    }
  if (typeof b.schemaVersion !== 'number' || b.schemaVersion > SCHEMA_VERSION)
    return {
      ok: false,
      error: 'This backup uses a newer database schema. Please update the app first.',
    }
  if (!b.tables || typeof b.tables !== 'object')
    return { ok: false, error: 'Backup has no data tables.' }

  const warnings: string[] = []
  const tables: BackupFile['tables'] = {}
  for (const name of DATA_TABLES) {
    const rows = (b.tables as Record<string, unknown>)[name]
    if (rows === undefined) continue
    if (!Array.isArray(rows)) return { ok: false, error: `Table "${name}" is malformed.` }
    const key = KEY_FIELD[name]
    const seen = new Set<string>()
    const clean: unknown[] = []
    let dupes = 0
    for (const row of rows) {
      if (
        !row ||
        typeof row !== 'object' ||
        typeof (row as Record<string, unknown>)[key] !== 'string'
      )
        return { ok: false, error: `Table "${name}" contains an invalid record.` }
      const id = (row as Record<string, string>)[key]
      if (seen.has(id)) {
        dupes++
        continue
      }
      seen.add(id)
      clean.push(row)
    }
    if (dupes) warnings.push(`${dupes} duplicate ${name} record(s) were skipped.`)
    // older backups are upgraded record by record (e.g. one person per to-do -> a list)
    tables[name] =
      b.schemaVersion < SCHEMA_VERSION
        ? clean.map((r) =>
            upgradeRecord(name, { ...(r as Record<string, unknown>) }, b.schemaVersion!),
          )
        : clean
  }
  // de-duplicate habit entries on [habitId+localDate] & occurrences on [taskId+localDate]
  for (const [name, a, c] of [
    ['habitEntries', 'habitId', 'localDate'],
    ['taskOccurrences', 'taskId', 'localDate'],
  ] as const) {
    const rows = (tables[name] ?? []) as Record<string, string>[]
    const seen = new Set<string>()
    const kept = rows.filter((r) => {
      const k = `${r[a]}|${r[c]}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    if (kept.length !== rows.length)
      warnings.push(`${rows.length - kept.length} duplicate ${name} for the same day were skipped.`)
    tables[name] = kept
  }

  const summary = summarize(tables)
  const total = Object.values(summary).reduce((a, n) => a + n, 0)
  if (total === 0) return { ok: false, error: 'This backup does not contain any records.' }
  if (b.schemaVersion < SCHEMA_VERSION)
    warnings.push('Backup is from an older version; it will be upgraded on import.')
  return { ok: true, backup: { ...(b as BackupFile), tables }, summary, warnings }
}

/** This phone's own settings: a replace import keeps them (Google link, who "Me" is, setup done). */
const KEEP_ON_REPLACE = new Set([...LOCAL_ONLY_SETTINGS, SETTING_ONBOARDED])

/**
 * Import inside a single transaction: either everything is written or nothing is.
 * `replace` makes this phone's data exactly the backup's: records missing from the backup are
 * deleted *as deletions* (so a family copy in Google and the family's other phones drop them
 * too, instead of syncing them back), and this phone's own settings are kept.
 * `merge` upserts by id (backup wins on conflicts).
 */
export async function importBackup(backup: BackupFile, mode: 'replace' | 'merge') {
  const tables = DATA_TABLES.map((t) => db.table(t))
  await db.transaction('rw', [...tables, db.tombstones], async () => {
    if (mode === 'replace')
      for (const name of DATA_TABLES) {
        const key = KEY_FIELD[name]
        const keep = new Set(
          ((backup.tables[name] ?? []) as Record<string, unknown>[]).map((r) => String(r[key])),
        )
        const existing = (await db.table(name).toCollection().primaryKeys()) as string[]
        const gone = existing.filter(
          (k) => !keep.has(k) && !(name === 'settings' && KEEP_ON_REPLACE.has(k)),
        )
        // per-record deletes write tombstones (the deleting hook); clear() would not
        await db.table(name).bulkDelete(gone)
        // what the backup brings back must not be held down by an older deletion
        if (name !== 'settings' && keep.size)
          await db.tombstones.bulkDelete([...keep].map((k) => `${name}:${k}`))
      }
    for (const name of DATA_TABLES) {
      const rows = backup.tables[name] as Record<string, unknown>[] | undefined
      if (!rows?.length) continue
      const filtered =
        name === 'settings' ? rows.filter((r) => !KEEP_ON_REPLACE.has(r.key as string)) : rows
      if (mode === 'merge' && (name === 'habitEntries' || name === 'taskOccurrences')) {
        // keep the unique [parent+localDate] constraint intact when merging
        const parent = name === 'habitEntries' ? 'habitId' : 'taskId'
        for (const row of filtered) {
          const clash = await db
            .table(name)
            .where(`[${parent}+localDate]`)
            .equals([row[parent] as string, row.localDate as string])
            .first()
          if (clash && clash.id !== row.id) continue
          await db.table(name).put(row)
        }
        continue
      }
      await db.table(name).bulkPut(filtered)
    }
  })
  await forgetMissingMe()
}

/**
 * "Me" on this phone points at a person who no longer exists (a replace import, or the family
 * copy was rebuilt): forget it, and with several people ask once "Who are you?".
 */
export async function forgetMissingMe() {
  const me = (await db.settings.get(ME_KEY))?.value as string | undefined
  if (!me || (await db.profiles.get(me))) return
  await db.settings.delete(ME_KEY)
  if ((await db.profiles.filter((p) => !p.archivedAt).count()) > 1)
    await db.settings.put({ key: ASK_WHO_KEY, value: true, updatedAt: nowIso() })
}

export function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function recordBackup(entry: {
  filename: string
  destination: 'download' | 'folder'
  status: 'success' | 'error'
  errorMessage?: string
}) {
  await db.backupHistory.add({ id: uuid(), createdAt: nowIso(), ...entry })
  // keep the history table small
  const all = await db.backupHistory.orderBy('createdAt').toArray()
  if (all.length > 100)
    await db.backupHistory.bulkDelete(all.slice(0, all.length - 100).map((r) => r.id))
}

export async function exportToDownload() {
  const backup = await buildBackup()
  const filename = backupFilename()
  downloadJson(backup, filename)
  await recordBackup({ filename, destination: 'download', status: 'success' })
  return filename
}
