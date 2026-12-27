/// <reference lib="webworker" />
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { db } from './db/db'
import { canCompleteFromReminder, completeLinked } from './db/links'
import { remindersDueAt } from './lib/pushSchedule'
import { followUpAfterFiring } from './lib/reminders'
import { syncPush } from './lib/push'
import { alertOptions } from './lib/notifications'
import { richReminder } from './lib/notifyRich'
import { drawReminderCard } from './lib/notifyCard'

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>
}

// App shell + versioned static assets only. User data lives in IndexedDB and
// backups/exports are never cached here.
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()
// the public privacy/terms pages are plain pages, not the app
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), {
    denylist: [/^\/(privacy|terms)\.html$/, /^\/api\//],
  }),
)

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting()
})

/* ---------- Always-on reminders ---------- */
// The push only says *when* ("at"); the reminder text comes from this phone's own data.

type ActionNotificationOptions = NotificationOptions & {
  actions?: { action: string; title: string }[]
  requireInteraction?: boolean
  image?: string
}

async function onPush(atMs: number) {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  // DayNest is open on screen: its own reminder runner shows the animated card instead
  if (windows.some((w) => w.visibilityState === 'visible')) return
  const due = await remindersDueAt(atMs)
  if (!due.length) {
    // browsers require a visible notification for every push
    await self.registration.showNotification('DayNest', {
      body: 'Open DayNest to see your day.',
      tag: 'daynest',
      icon: '/pwa-192.png',
      badge: '/pwa-192.png',
      data: { url: '/' },
    })
    return
  }
  // more than 3 at once: 2 cards + one that lists the rest (all of them count as shown)
  const shown = due.length > 3 ? due.slice(0, 2) : due
  let followUps = false
  for (const r of due) {
    const wasSnooze =
      !!r.snoozedUntil && Math.abs(new Date(r.snoozedUntil).getTime() - atMs) < 60_000
    const followUp = followUpAfterFiring(r, new Date(atMs), wasSnooze)
    followUps ||= !!followUp
    await db.reminders.update(r.id, {
      lastFiredSlot: wasSnooze ? r.lastFiredSlot : new Date(atMs).toISOString(),
      snoozedUntil: followUp,
    })
  }
  if (due.length > shown.length) {
    const rest = due.slice(shown.length)
    await self.registration.showNotification(`🔔 ${rest.length} more reminders`, {
      body: rest.map((r) => `${r.emoji} ${r.title}`).join('\n'),
      tag: 'reminder-more',
      icon: '/pwa-192.png',
      badge: '/pwa-192.png',
      data: { url: '/' },
    })
  }
  if (followUps) await syncPush({ getReg: async () => self.registration }).catch(() => undefined)
  for (const r of shown) {
    const canComplete = canCompleteFromReminder(r)
    const rich = await richReminder(r, new Date(atMs))
    const options: ActionNotificationOptions = {
      body: r.message,
      tag: `reminder-${r.id}`,
      icon: '/pwa-192.png',
      badge: '/pwa-192.png',
      ...(rich.image ? { image: rich.image } : {}),
      data: { url: rich.url, reminderId: r.id },
      ...alertOptions(r.priority === 'high', true),
      actions: [
        ...(canComplete ? [{ action: 'done', title: 'Mark done ✓' }] : []),
        { action: 'snooze', title: 'Snooze 10 min' },
      ],
    }
    await self.registration.showNotification(`${r.emoji} ${r.title}`, options)
  }
}

self.addEventListener('push', (event) => {
  let at = Date.now()
  let test = false
  try {
    const data = event.data?.json() as { at?: number; test?: boolean } | undefined
    if (typeof data?.at === 'number') at = data.at
    test = data?.test === true
  } catch {
    /* empty or non-JSON push: treat as "now" */
  }
  event.waitUntil(test ? showTest() : onPush(at))
})

/** "Send test" from the app: always shown, so sound / banner / vibration can be checked. */
async function showTest() {
  const image = await drawReminderCard({
    emoji: '🔔',
    title: 'Test reminder',
    line: 'Tap to open the reminder card',
    theme: 'day',
  })
  const options: ActionNotificationOptions = {
    body: 'Reminders will look, sound and vibrate like this, even when DayNest is closed.',
    tag: 'daynest-test',
    icon: '/pwa-192.png',
    badge: '/pwa-192.png',
    ...(image ? { image } : {}),
    data: { url: '/?reminder=test' },
    ...alertOptions(false, true),
  }
  return self.registration.showNotification('🔔 DayNest test reminder', options)
}

// Tap a notification (or one of its buttons).
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = (event.notification.data ?? {}) as { url?: string; reminderId?: string }
  const url = data.url ?? '/'
  event.waitUntil(
    (async () => {
      if (event.action === 'done' && data.reminderId) {
        const r = await db.reminders.get(data.reminderId)
        if (r) await completeLinked(r)
        await syncPush({ getReg: async () => self.registration }).catch(() => undefined)
        return
      }
      if (event.action === 'snooze' && data.reminderId) {
        await db.reminders.update(data.reminderId, {
          snoozedUntil: new Date(Date.now() + 10 * 60_000).toISOString(),
        })
        await syncPush({ getReg: async () => self.registration }).catch(() => undefined)
        return
      }
      // Tapping the notification itself opens DayNest on that reminder's full card
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const reminderId = new URL(url, self.location.origin).searchParams.get('reminder')
      for (const client of all) {
        if ('focus' in client) {
          await client.focus()
          if (reminderId) client.postMessage({ type: 'open-reminder', id: reminderId })
          else if ('navigate' in client && url !== '/')
            await (client as WindowClient).navigate(url).catch(() => undefined)
          return
        }
      }
      await self.clients.openWindow(url)
    })(),
  )
})
