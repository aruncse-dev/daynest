import { useEffect, useState } from 'react'
import { Archive, Trash2 } from 'lucide-react'
import { archiveTask, deleteTask, saveTask } from '@/db/actions'
import { getLinkedReminder, MORNING_OF, syncTaskReminder } from '@/db/links'
import type { RecurrenceRule, Task } from '@/db/types'
import { addLocalDays, todayLocal } from '@/lib/date'
import { useDefaultPeople } from '@/lib/hooks'
import { toast, useUI } from '@/store/ui'
import {
  Button,
  Chip,
  ConfirmButton,
  DayPicker,
  Field,
  Input,
  Segmented,
  Select,
  Sheet,
  TextArea,
  Toggle,
} from '@/components/ui'
import { RemindPicker } from './RemindPicker'
import { PeoplePicker } from '@/components/PeoplePicker'

type RepeatKey = 'none' | RecurrenceRule['type'] | 'months2' | 'months3' | 'yearly'
const EVERY: Record<string, number> = { months2: 2, months3: 3, yearly: 12 }
function repeatKeyOf(r?: RecurrenceRule | null): RepeatKey {
  if (!r) return 'none'
  if (r.type === 'monthly' && r.every && r.every > 1)
    return r.every === 12 ? 'yearly' : r.every === 3 ? 'months3' : 'months2'
  return r.type
}

export function QuickAddSheet() {
  const close = useUI((s) => s.closeSheet)
  const openSheet = useUI((s) => s.openSheet)
  const [title, setTitle] = useState('')
  const [when, setWhen] = useState<'today' | 'tomorrow' | 'someday'>('today')
  const [important, setImportant] = useState(false)
  const [people, setPeople] = useState<string[]>(useDefaultPeople())

  const submit = async () => {
    if (!title.trim()) return
    const today = todayLocal()
    await saveTask({
      title: title.trim(),
      dueDate: when === 'today' ? today : when === 'tomorrow' ? addLocalDays(today, 1) : null,
      priority: important ? 'high' : 'normal',
      category: 'Personal',
      profileIds: people,
      status: 'open',
    })
    toast('To-do added', { emoji: '✅' })
    close()
  }

  return (
    <Sheet
      title="Add"
      onClose={close}
      footer={
        <>
          <Button
            variant="outline"
            onClick={() => openSheet({ type: 'task', defaults: { title, profileIds: people } })}
          >
            Time & reminder…
          </Button>
          <Button className="flex-1" onClick={submit} disabled={!title.trim()}>
            Add
          </Button>
        </>
      }
    >
      <Segmented
        label="Kind"
        value="todo"
        onChange={(v) =>
          v === 'routine' &&
          openSheet({
            type: 'habit',
            defaults: { title: title.trim() || undefined, profileId: people[0] ?? null },
          })
        }
        options={[
          { value: 'todo', label: 'To-do' },
          { value: 'routine', label: 'Routine (every day)' },
        ]}
      />
      <Input
        autoFocus
        placeholder="What would you like to do?"
        maxLength={120}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && submit()}
        aria-label="Task title"
      />
      <PeoplePicker value={people} onChange={setPeople} />
      <div className="flex flex-wrap gap-2">
        {(['today', 'tomorrow', 'someday'] as const).map((w) => (
          <Chip key={w} active={when === w} onClick={() => setWhen(w)}>
            {w[0].toUpperCase() + w.slice(1)}
          </Chip>
        ))}
        <Chip active={important} onClick={() => setImportant(!important)}>
          ⭐ Important
        </Chip>
      </div>
    </Sheet>
  )
}

export function TaskSheet({
  task,
  defaults,
  remindBefore,
}: {
  task?: Task
  defaults?: Partial<Task>
  remindBefore?: number
}) {
  const close = useUI((s) => s.closeSheet)
  const fallbackPeople = useDefaultPeople()
  const base = { ...defaults, ...task }
  const [title, setTitle] = useState(base.title ?? '')
  const [notes, setNotes] = useState(base.notes ?? '')
  const [dueDate, setDueDate] = useState<string>(
    base.dueDate === undefined ? todayLocal() : (base.dueDate ?? ''),
  )
  const [dueTime, setDueTime] = useState(base.dueTime ?? '')
  const [important, setImportant] = useState(
    base.priority === 'high' || base.priority === 'important',
  )
  const [repeat, setRepeat] = useState<RepeatKey>(repeatKeyOf(base.recurrenceRule))
  const [days, setDays] = useState<number[]>(
    base.recurrenceRule?.type === 'selectedDays' ? base.recurrenceRule.days : [1, 3, 5],
  )
  const [remind, setRemind] = useState<number | null>(remindBefore ?? null)
  const [people, setPeople] = useState<string[]>(base.profileIds ?? fallbackPeople)

  useEffect(() => {
    if (task)
      void getLinkedReminder('task', task.id).then((r) => setRemind(r?.link?.before ?? null))
  }, [task])

  const save = async () => {
    if (!title.trim()) return
    let rule: RecurrenceRule | null = null
    if (repeat === 'selectedDays') rule = { type: 'selectedDays', days }
    else if (EVERY[repeat]) rule = { type: 'monthly', every: EVERY[repeat] }
    else if (repeat !== 'none')
      rule = { type: repeat as 'daily' | 'weekdays' | 'weekly' | 'monthly' }
    const saved = await saveTask({
      id: task?.id,
      title: title.trim(),
      notes: notes.trim() || undefined,
      dueDate: dueDate || (rule ? todayLocal() : null),
      dueTime: dueTime || null,
      priority: important ? 'high' : 'normal',
      category: task?.category ?? 'Personal',
      profileIds: people,
      goalId: task?.goalId ?? null,
      recurrenceRule: rule,
      status: task?.status ?? 'open',
      completedAt: task?.completedAt ?? null,
      archivedAt: task?.archivedAt ?? null,
    })
    // a time-based reminder needs a time; fall back to the morning of the day
    await syncTaskReminder(
      saved,
      remind !== null && remind !== MORNING_OF && !saved.dueTime ? MORNING_OF : remind,
    )
    toast(task ? 'To-do updated' : 'To-do added', { emoji: '✅' })
    close()
  }

  return (
    <Sheet
      title={task ? 'Edit to-do' : 'New to-do'}
      onClose={close}
      footer={
        <>
          {task && (
            <>
              <ConfirmButton
                onConfirm={async () => {
                  await deleteTask(task.id)
                  toast('To-do deleted')
                  close()
                }}
                confirmText="Delete?"
              >
                <Trash2 size={16} />
              </ConfirmButton>
              <Button
                variant="outline"
                aria-label="Archive to-do"
                onClick={async () => {
                  await archiveTask(task.id)
                  toast('To-do archived', { emoji: '📦' })
                  close()
                }}
              >
                <Archive size={16} />
              </Button>
            </>
          )}
          <Button className="flex-1" onClick={save} disabled={!title.trim()}>
            Save
          </Button>
        </>
      }
    >
      <Field label="To-do">
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={120}
          placeholder="e.g. Call the bank"
        />
      </Field>
      <PeoplePicker value={people} onChange={setPeople} />
      <div className="grid grid-cols-2 gap-3">
        <Field
          label={repeat === 'none' ? 'Date' : 'Starts on'}
          hint={repeat === 'none' ? 'Empty = someday' : undefined}
        >
          <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </Field>
        <Field label="Time (optional)">
          <Input type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} />
        </Field>
      </div>
      <Field label="Remind me">
        <RemindPicker id="task-remind" value={remind} onChange={setRemind} hasTime={!!dueTime} />
      </Field>
      <Field label="Repeat">
        <Select value={repeat} onChange={(e) => setRepeat(e.target.value as RepeatKey)}>
          <option value="none">Does not repeat</option>
          <option value="daily">Every day</option>
          <option value="weekdays">Weekdays (Mon–Fri)</option>
          <option value="selectedDays">Selected days…</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
          <option value="months2">Every 2 months</option>
          <option value="months3">Every 3 months</option>
          <option value="yearly">Yearly</option>
        </Select>
      </Field>
      {repeat === 'selectedDays' && <DayPicker value={days} onChange={setDays} />}
      <label className="flex items-center justify-between gap-3">
        <span className="text-sm">⭐ Important</span>
        <Toggle checked={important} onChange={setImportant} label="Important" />
      </label>
      <Field label="Notes (optional)">
        <TextArea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
      </Field>
    </Sheet>
  )
}
