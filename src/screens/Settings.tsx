import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { db, SCHEMA_VERSION } from '@/db/db'
import { setSetting } from '@/db/actions'
import { startOver } from '@/lib/reset'
import { SETTING_ONBOARDED } from '@/db/keys'
import { exportToDownload, importBackup, validateBackup, type ValidationResult } from '@/lib/backup'
import {
  backupToFolder,
  chooseFolder,
  folderBackupSupported,
  forgetFolder,
  getFolderHandle,
  RETENTION_KEY,
} from '@/lib/folderBackup'
import { usePrimaryProfile, useSetting } from '@/lib/hooks'
import { toast, useUI } from '@/store/ui'
import {
  Avatar,
  Button,
  ConfirmButton,
  IconButton,
  Input,
  Segmented,
  Select,
  Sheet,
  Toggle,
} from '@/components/ui'
import { CloudCard, useCloud } from '@/components/CloudCard'
import { FamilySharingSheet } from '@/components/FamilyShare'
import { familyConfigured, signInTrace } from '@/lib/cloud/google'
import {
  IconAuto,
  IconBackup,
  IconCloud,
  IconDark,
  IconJoin,
  IconLight,
  IconLook,
  IconMore,
  IconNight,
  IconNoServer,
  IconPhone,
  IconPlay,
  IconPrivacy,
  IconSound,
  IconSuggest,
  IconSync,
  IconWarning,
} from '@/components/icons'
import { useAppUpdate } from '@/lib/appUpdate'
import { Tour } from '@/components/Tour'
import { setPhoneFree } from '@/db/phoneFree'
import { DEFAULT_QUIET, QUIET_KEY, type QuietHours } from '@/lib/quietHours'
import { formatShort } from '@/lib/suggest'

/** One short page. Rarely-needed options sit inside "More" rows instead of extra tabs. */
/** Reload DayNest (a Home Screen app has no reload button), picking up any new version first. */
async function restartApp() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    await reg?.update()
    reg?.waiting?.postMessage({ type: 'SKIP_WAITING' })
  } catch {
    /* offline: just reload */
  }
  setTimeout(() => window.location.reload(), 300)
}

type Panel = 'look' | 'night' | 'backup' | 'more' | 'family'

/** Settings: a few rows; each opens a small sheet. */
export function Settings() {
  const me = usePrimaryProfile()
  const openSheet = useUI((s) => s.openSheet)
  const theme = useSetting<'light' | 'dark' | 'system'>('theme', 'system')
  const sound = useSetting('reminderSound', true)
  const quiet = useSetting<QuietHours>(QUIET_KEY, DEFAULT_QUIET)
  const lastBackup = useLiveQuery(
    () =>
      db.backupHistory
        .orderBy('createdAt')
        .reverse()
        .filter((h) => h.status === 'success')
        .first(),
    [],
  )
  const navigate = useNavigate()
  const [panel, setPanel] = useState<Panel | null>(null)
  const cloud = useCloud()
  const [tour, setTour] = useState(false)
  const close = () => setPanel(null)

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-2">
        <IconButton label="Back" onClick={() => navigate(-1)}>
          <ArrowLeft size={18} />
        </IconButton>
        <h1 className="text-[24px] font-bold tracking-[-0.3px]">Settings</h1>
      </div>

      <UpdateRow />

      {me && (
        <Group>
          <Row onClick={() => openSheet({ type: 'profile', profile: me })}>
            <Avatar avatar={me.avatar} color={me.color} size={36} />
            <span className="flex-1 font-semibold">{me.name}</span>
            <ChevronRight size={18} className="text-muted" />
          </Row>
        </Group>
      )}

      <CloudCard />

      <Group>
        {familyConfigured() && (
          <NavRow
            icon={<IconJoin />}
            title="Family sharing"
            sub={cloud.on ? 'Invite · who has access' : 'Join a family'}
            onClick={() => setPanel('family')}
          />
        )}
        <NavRow
          icon={<IconLook />}
          title="Look & sound"
          sub={`${theme === 'system' ? 'Auto' : theme === 'dark' ? 'Dark' : 'Light'} · chime ${sound ? 'on' : 'off'}`}
          onClick={() => setPanel('look')}
        />
        <NavRow
          icon={<IconNight />}
          title="Phone-free nights"
          sub={quiet.enabled ? `${formatShort(quiet.start)} – ${formatShort(quiet.end)}` : 'Off'}
          onClick={() => setPanel('night')}
        />
        <NavRow
          icon={<IconBackup />}
          title="Backup file"
          sub={
            lastBackup
              ? `Last ${new Date(lastBackup.createdAt).toLocaleDateString([], { day: 'numeric', month: 'short' })}`
              : 'None yet'
          }
          onClick={() => setPanel('backup')}
        />
        <NavRow
          icon={<IconMore />}
          title="More"
          sub="Tour · Privacy · Start over"
          onClick={() => setPanel('more')}
        />
      </Group>

      <p className="px-1 text-center text-[11px] text-muted">
        DayNest {__APP_VERSION__} · build {__BUILD_ID__}
      </p>

      {panel === 'look' && (
        <Sheet title="Look & sound" onClose={close}>
          <Segmented
            label="Theme"
            value={theme}
            onChange={(v) => setSetting('theme', v)}
            options={[
              { value: 'light', label: <IconLabel icon={<IconLight />} text="Light" /> },
              { value: 'dark', label: <IconLabel icon={<IconDark />} text="Dark" /> },
              { value: 'system', label: <IconLabel icon={<IconAuto />} text="Auto" /> },
            ]}
          />
          <label className="flex items-center justify-between gap-3 rounded-xl bg-surface2 p-3 text-sm">
            <IconLabel icon={<IconSound />} text="Chime on reminders" />
            <Toggle
              checked={sound}
              onChange={(v) => setSetting('reminderSound', v)}
              label="Chime on reminders"
            />
          </label>
        </Sheet>
      )}

      {panel === 'family' && <FamilySharingSheet onClose={close} />}

      {panel === 'night' && (
        <Sheet title="Phone-free nights" onClose={close}>
          <PhoneFreeGroup />
        </Sheet>
      )}

      {panel === 'backup' && (
        <Sheet title="Backup file" onClose={close}>
          <BackupGroup />
        </Sheet>
      )}

      {panel === 'more' && (
        <Sheet title="More" onClose={close}>
          <Group>
            <Row
              onClick={() => {
                close()
                setTour(true)
              }}
            >
              <IconPlay className="text-xl text-sage-ink" />
              <span className="flex-1">30-second tour</span>
              <ChevronRight size={18} className="text-muted" />
            </Row>
            <Row onClick={() => navigate('/setup')}>
              <IconSuggest className="text-xl text-sage-ink" />
              <span className="flex-1">Suggestions again</span>
              <ChevronRight size={18} className="text-muted" />
            </Row>
            <Row onClick={() => void restartApp()}>
              <IconSync className="text-xl text-sage-ink" />
              <span className="flex-1">
                Restart app
                <small className="block text-[11px] text-muted">Gets the latest version</small>
              </span>
              <ChevronRight size={18} className="text-muted" />
            </Row>
          </Group>
          <div className="rounded-[18px] border border-line bg-surface px-3.5 py-3 text-sm">
            <b className="flex items-center gap-1.5">
              <IconPrivacy className="text-lg text-sage-ink" /> Privacy
            </b>
            <ul className="mt-1.5 grid gap-1.5 text-xs text-muted">
              <li>
                <IconLabel icon={<IconPhone />} text="Saved on this phone" />
              </li>
              <li>
                <IconLabel icon={<IconCloud />} text="Google mode: encrypted in your own Drive" />
              </li>
              <li>
                <IconLabel
                  icon={<IconNoServer />}
                  text="No ads, no tracking; your data never reaches DayNest"
                />
              </li>
              <li>
                <IconLabel
                  icon={<IconWarning />}
                  text="Clearing browser data erases it: keep a backup"
                />
              </li>
            </ul>
            <p className="mt-2 flex gap-3 text-xs font-semibold">
              <a className="text-sage-ink" href="/privacy.html" target="_blank" rel="noreferrer">
                Privacy policy
              </a>
              <a className="text-sage-ink" href="/terms.html" target="_blank" rel="noreferrer">
                Terms
              </a>
            </p>
            <StorageLine />
          </div>
          <SignInLog />
          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-muted">
              data v{SCHEMA_VERSION} ·{' '}
              {new Date(__BUILD_TIME__).toLocaleDateString([], { day: 'numeric', month: 'short' })}
            </span>
            <ConfirmButton
              className="!min-h-9 !px-3 !text-xs"
              confirmText="Erase this phone?"
              onConfirm={async () => {
                await startOver()
                toast('Erased. Starting over')
              }}
            >
              Start over
            </ConfirmButton>
          </div>
        </Sheet>
      )}

      {tour && <Tour onClose={() => setTour(false)} />}
    </div>
  )
}

/** Icon + words on one line. */
function IconLabel({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className="text-[17px] leading-none">
        {icon}
      </span>
      {text}
    </span>
  )
}

function NavRow({
  icon,
  title,
  sub,
  onClick,
}: {
  icon: ReactNode
  title: string
  sub: string
  onClick: () => void
}) {
  return (
    <Row onClick={onClick}>
      <span
        aria-hidden
        className="grid size-9 shrink-0 place-items-center rounded-xl bg-sage-soft text-[20px] text-sage-ink"
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        {title}
        <small className="block truncate text-[11px] text-muted">{sub}</small>
      </span>
      <ChevronRight size={18} className="text-muted" />
    </Row>
  )
}

/** Shown when this phone runs an older DayNest than the one deployed. */
function UpdateRow() {
  const { available, latest, apply } = useAppUpdate()
  if (!available) return null
  return (
    <section className="flex items-center gap-3 rounded-[18px] border border-amber-ink/30 bg-amber-soft px-3.5 py-3 text-sm">
      <RefreshCw size={18} className="shrink-0 text-amber-ink" />
      <span className="flex-1">
        <b>Update available</b>
        <small className="block text-[11px] text-muted">
          You have build {__BUILD_ID__}
          {latest ? `; the latest is ${latest}` : ''}. Updating keeps your data.
        </small>
      </span>
      <Button size="sm" onClick={() => apply?.()}>
        Update
      </Button>
    </section>
  )
}

/**
 * Phone-free nights: quiet hours + a "No phone after 10 PM" habit with a reminder 15 minutes
 * before. The habit and its reminder show up in Routines like any other.
 */
function PhoneFreeGroup() {
  const quiet = useSetting<QuietHours>(QUIET_KEY, DEFAULT_QUIET)
  const me = usePrimaryProfile()
  const update = (patch: Partial<QuietHours>) =>
    setPhoneFree({ ...quiet, ...patch }, me?.id ?? null)
  return (
    <Group>
      <Row>
        <span className="flex-1">
          🌙 Phone-free nights
          <small className="block text-[11px] text-muted">
            {quiet.enabled
              ? `Reminder at ${formatShort(shiftTime(quiet.start, -15))}, other reminders quiet until ${formatShort(quiet.end)}`
              : 'A habit + reminder to put the phone down at night'}
          </small>
        </span>
        <Toggle
          checked={quiet.enabled}
          onChange={(v) => update({ enabled: v, muteNudges: true })}
          label="Phone-free nights"
        />
      </Row>
      {quiet.enabled && (
        <div className="grid gap-2 px-3.5 py-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1">
              <span className="text-muted">Phone down at</span>
              <Input
                type="time"
                value={quiet.start}
                onChange={(e) => e.target.value && update({ start: e.target.value })}
                className="!min-h-10"
              />
            </label>
            <label className="grid gap-1">
              <span className="text-muted">Until</span>
              <Input
                type="time"
                value={quiet.end}
                onChange={(e) => e.target.value && update({ end: e.target.value })}
                className="!min-h-10"
              />
            </label>
          </div>
          <p className="text-muted">
            Important reminders still come through. A web app can't lock your phone. For extra help,
            turn on <b>Bedtime mode</b> (Android) or <b>Downtime</b> (iPhone) for the same hours.
          </p>
        </div>
      )}
    </Group>
  )
}

const shiftTime = (t: string, m: number) => {
  const [h, mm] = t.split(':').map(Number)
  const total = (((h * 60 + mm + m) % 1440) + 1440) % 1440
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

function Group({ children }: { children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-[18px] border border-line bg-surface [&>*+*]:border-t [&>*+*]:border-line-soft">
      {children}
    </section>
  )
}

function Row({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  const cls = 'flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left text-sm'
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} hover:bg-surface2`}>
      {children}
    </button>
  ) : (
    <div className={cls}>{children}</div>
  )
}

function StorageLine() {
  const [info, setInfo] = useState<{ usage?: number; persisted?: boolean }>({})
  useEffect(() => {
    void (async () => {
      try {
        const est = await navigator.storage?.estimate?.()
        const persisted = await navigator.storage?.persisted?.()
        setInfo({ usage: est?.usage, persisted })
      } catch {
        /* unsupported */
      }
    })()
  }, [])
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
      <span>Using {info.usage === undefined ? '—' : `${(info.usage / 1e6).toFixed(1)} MB`}</span>
      {!info.persisted && navigator.storage?.persist && (
        <Button
          size="sm"
          variant="soft"
          onClick={async () => {
            const ok = await navigator.storage.persist()
            setInfo((i) => ({ ...i, persisted: ok }))
            toast(
              ok
                ? 'Your browser will keep DayNest data'
                : 'Browser declined. Installing the app usually helps',
            )
          }}
        >
          Ask browser to keep my data
        </Button>
      )}
    </div>
  )
}

function BackupGroup() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<Extract<ValidationResult, { ok: true }> | null>(null)
  const [folderName, setFolderName] = useState<string | null>(null)
  const retention = useSetting(RETENTION_KEY, 30)
  const last = useLiveQuery(
    () =>
      db.backupHistory
        .orderBy('createdAt')
        .reverse()
        .filter((h) => h.status === 'success')
        .first(),
    [],
  )
  const supported = folderBackupSupported()

  useEffect(() => {
    void getFolderHandle().then((h) => setFolderName(h?.name ?? null))
  }, [])

  const onFile = async (file: File) => {
    try {
      const result = validateBackup(await file.text())
      if (!result.ok) toast(result.error, { emoji: '⚠️' })
      else setPending(result)
    } catch {
      toast('Could not read that file', { emoji: '⚠️' })
    }
  }

  return (
    <Group>
      <div className="px-3.5 py-3">
        <div className="text-sm">Backup</div>
        <div className="text-[11px] text-muted">
          {last
            ? `Last backup ${new Date(last.createdAt).toLocaleDateString([], { day: 'numeric', month: 'short' })}`
            : 'No backup yet. Save one now and then.'}
        </div>
        <div className="mt-2.5 flex gap-2">
          <Button
            size="sm"
            onClick={async () => {
              try {
                await exportToDownload()
                toast('Backup saved to your downloads', { emoji: '💾' })
              } catch {
                toast('Backup failed', { emoji: '⚠️' })
              }
            }}
          >
            Save backup
          </Button>
          <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
            Restore from file
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void onFile(f)
              e.target.value = ''
            }}
          />
        </div>
      </div>
      {supported && (
        <details className="px-3.5 py-3 text-sm">
          <summary className="cursor-pointer">Automatic daily backup to a folder</summary>
          <p className="mt-2 text-xs text-muted">
            {folderName
              ? `Saving one copy a day to “${folderName}” when you open DayNest.`
              : 'Pick a folder, for example a Google Drive folder on this device. DayNest saves one copy a day whenever you open it.'}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="soft"
              onClick={async () => {
                try {
                  const n = await chooseFolder()
                  if (n) {
                    setFolderName(n)
                    const r = await backupToFolder(true)
                    toast(r.message, { emoji: r.ok ? '📁' : '⚠️' })
                  }
                } catch {
                  /* cancelled */
                }
              }}
            >
              {folderName ? 'Change folder' : 'Choose folder'}
            </Button>
            {folderName && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const r = await backupToFolder(true)
                    toast(r.message, { emoji: r.ok ? '✅' : '⚠️' })
                  }}
                >
                  Back up now
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await forgetFolder()
                    setFolderName(null)
                  }}
                >
                  Stop
                </Button>
                <Select
                  className="!min-h-9 max-w-36 text-xs"
                  value={retention}
                  onChange={(e) => setSetting(RETENTION_KEY, Number(e.target.value))}
                  aria-label="How many copies to keep"
                >
                  {[7, 14, 30, 60].map((n) => (
                    <option key={n} value={n}>
                      Keep {n} copies
                    </option>
                  ))}
                </Select>
              </>
            )}
          </div>
        </details>
      )}
      {pending && <ImportDialog pending={pending} onClose={() => setPending(null)} />}
    </Group>
  )
}

function ImportDialog({
  pending,
  onClose,
}: {
  pending: Extract<ValidationResult, { ok: true }>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const s = pending.summary
  const rows: [string, number][] = [
    ['Profiles', s.profiles],
    ['Tasks', s.tasks],
    ['Task completions', s.taskOccurrences],
    ['Habits', s.habits],
    ['Habit check-ins', s.habitEntries],
    ['Events', s.events],
    ['Goals', s.goals],
    ['Reminders', s.reminders],
    ['Wellness sessions', s.wellnessSessions],
  ]
  return (
    <Sheet
      title="Restore backup"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            className="flex-1"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await importBackup(pending.backup, mode)
                await setSetting(SETTING_ONBOARDED, true)
                toast('Backup restored', { emoji: '✅' })
                onClose()
              } catch (e) {
                toast(
                  `Import failed — nothing was changed. ${e instanceof Error ? e.message : ''}`,
                  { emoji: '⚠️' },
                )
                setBusy(false)
              }
            }}
          >
            {mode === 'replace' ? 'Replace my data' : 'Merge into my data'}
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted">
        Exported {new Date(pending.backup.exportedAt).toLocaleString()} · app v
        {pending.backup.appVersion}
      </p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl bg-surface2 p-3 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2">
            <span className="text-muted">{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      {pending.warnings.map((w) => (
        <p key={w} className="text-xs text-amber-ink">
          ⚠️ {w}
        </p>
      ))}
      <Segmented
        label="Import mode"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'merge', label: 'Merge' },
          { value: 'replace', label: 'Replace all' },
        ]}
      />
      <p className="text-xs text-muted">
        {mode === 'merge'
          ? 'Adds records from the backup and updates matching ones. Nothing is deleted.'
          : 'Deletes everything currently in DayNest on this device, then restores the backup.'}{' '}
        The import runs as one transaction — if anything fails, your existing data is left
        untouched.
      </p>
    </Sheet>
  )
}

/** The last Google sign-in steps on this phone (no emails or tokens): for a screenshot. */
function SignInLog() {
  const [steps] = useState(signInTrace)
  // only worth showing when the last sign-in didn't finish
  const last = steps[steps.length - 1]?.[1] ?? ''
  if (!steps.length || /(ready|signed in|done)/.test(last)) return null
  return (
    <details className="rounded-[18px] border border-line bg-surface px-3.5 py-2.5 text-xs">
      <summary className="cursor-pointer font-semibold text-muted">Google sign-in log</summary>
      <ol className="mt-1.5 grid gap-0.5 font-mono text-[11px] text-muted">
        {steps.map(([t, s], i) => (
          <li key={i}>
            {new Date(t).toLocaleString([], {
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}{' '}
            · {s}
          </li>
        ))}
      </ol>
    </details>
  )
}
