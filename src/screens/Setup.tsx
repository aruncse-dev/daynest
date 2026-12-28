import { CloudFlow } from '@/components/CloudCard'
import {
  familyConfigured,
  googleConfigured,
  peekRedirectError,
  peekResume,
  prepareGoogle,
} from '@/lib/cloud/google'
import { pendingInvite } from '@/lib/cloud/invite'
import { JoinFlow } from '@/components/FamilyShare'
import { useEffect, useState, type ReactNode } from 'react'
import { IconCloud, IconJoin, IconPhone, IconPlay } from '@/components/icons'
import { useNavigate } from 'react-router-dom'
import { setSetting } from '@/db/actions'
import { SETTING_ONBOARDED } from '@/db/keys'
import { addMembers, ensureProfile } from '@/db/setup'
import { ROLES, type FamilyRole } from '@/lib/family'
import { useMembers, usePrimaryProfile } from '@/lib/hooks'
import { AnimatedBackground } from '@/components/layout/AnimatedBackground'
import { Button, Input, cx } from '@/components/ui'
import { Tour } from '@/components/Tour'

type Step = 'welcome' | 'you' | 'family' | 'done'
const ME_AVATARS = ['🙂', '😊', '👩', '👨', '🧔', '👱‍♀️']

export function Setup({ onboarding = false }: { onboarding?: boolean }) {
  const navigate = useNavigate()
  const me = usePrimaryProfile()
  const steps: Step[] = [...(onboarding ? (['welcome'] as Step[]) : []), 'you', 'family', 'done']
  const [step, setStep] = useState<Step>(steps[0])
  const [tour, setTour] = useState(false)
  const [name, setName] = useState(me?.name ?? '')
  const [avatar, setAvatar] = useState(me?.avatar ?? '')
  const [busy, setBusy] = useState(false)
  const members = useMembers()
  const [drafts, setDrafts] = useState<{ name: string; role: FamilyRole }[]>([])
  const idx = steps.indexOf(step)
  const go = (d: number) => setStep(steps[Math.max(0, Math.min(steps.length - 1, idx + d))])

  const finish = async () => {
    setBusy(true)
    try {
      const meId = await ensureProfile(name, avatar)
      void meId
      await addMembers(drafts)
      // nothing is pre-made: people add their own routines and to-dos with ＋
      setStep('done')
    } finally {
      setBusy(false)
    }
  }
  const enterApp = async () => {
    await setSetting(SETTING_ONBOARDED, true)
    if (!onboarding) navigate('/')
  }
  const progressSteps = steps.filter((s) => s !== 'welcome' && s !== 'done')

  return (
    <div className="fixed inset-0 z-30 flex flex-col overflow-hidden bg-[var(--bg)]">
      <AnimatedBackground leaves={8} intense />
      <div className="mx-auto flex h-full w-full max-w-[480px] flex-col px-5 pt-[max(18px,env(safe-area-inset-top))]">
        {step !== 'welcome' && step !== 'done' && (
          <div
            className="mb-4 flex items-center gap-1.5"
            aria-label={`Step ${progressSteps.indexOf(step) + 1} of ${progressSteps.length}`}
          >
            {progressSteps.map((s) => (
              <span
                key={s}
                className={cx(
                  'h-1.5 flex-1 rounded-full transition-colors',
                  steps.indexOf(s) <= idx ? 'bg-sage' : 'bg-line',
                )}
              />
            ))}
            {!onboarding && (
              <button
                type="button"
                onClick={() => navigate(-1)}
                className="ml-2 text-xs font-semibold text-muted"
              >
                Close
              </button>
            )}
          </div>
        )}
        <div key={step} className="-mx-2 flex-1 overflow-y-auto px-2 pb-4 pt-3 animate-rise">
          {step === 'welcome' && <Welcome onStart={() => go(1)} onTour={() => setTour(true)} />}
          {step === 'you' && (
            <StepShell
              emoji="👋"
              title="Let's set up your day"
              sub="First, what should we call you?"
            >
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                maxLength={40}
                autoFocus
              />
              <div className="mt-4 flex flex-wrap gap-2">
                {[name.trim()[0]?.toUpperCase() ?? 'A', ...ME_AVATARS].map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={avatar === a}
                    onClick={() => setAvatar(a)}
                    className={cx(
                      'grid size-12 place-items-center rounded-full bg-[#dce9dc] text-xl transition',
                      avatar === a && 'ring-2 ring-sage ring-offset-2 ring-offset-[var(--bg)]',
                    )}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </StepShell>
          )}
          {step === 'family' && (
            <StepShell
              emoji="🏡"
              title="Do you keep track of family too?"
              sub="Optional. Add your spouse, kids or parents to track their routines, activities and appointments on this phone. Nothing is shared."
            >
              {members.length > 0 && (
                <p className="mb-3 text-xs text-muted">
                  Already added: {members.map((m) => m.name).join(', ')}
                </p>
              )}
              <div className="grid gap-2">
                {drafts.map((d, i) => {
                  const r = ROLES.find((x) => x.value === d.role)!
                  return (
                    <div
                      key={i}
                      className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-2"
                    >
                      <span
                        className="grid size-10 shrink-0 place-items-center rounded-full text-xl"
                        style={{ background: r.color }}
                      >
                        {r.avatar}
                      </span>
                      <Input
                        value={d.name}
                        onChange={(e) =>
                          setDrafts(
                            drafts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                          )
                        }
                        placeholder={`${r.label} name`}
                        aria-label={`${r.label} name`}
                        maxLength={30}
                        autoFocus
                      />
                      <button
                        type="button"
                        aria-label="Remove"
                        onClick={() => setDrafts(drafts.filter((_, j) => j !== i))}
                        className="grid size-10 shrink-0 place-items-center rounded-xl text-muted hover:bg-surface2"
                      >
                        ✕
                      </button>
                    </div>
                  )
                })}
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {ROLES.filter((r) => r.value !== 'other').map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    onClick={() => setDrafts([...drafts, { name: '', role: r.value }])}
                    className="grid justify-items-center gap-1 rounded-2xl border border-dashed border-sage-line bg-surface/70 py-3 text-xs font-semibold text-sage-ink active:scale-95"
                  >
                    <span className="text-2xl">{r.avatar}</span>+{' '}
                    {r.value === 'spouse' ? 'Spouse' : r.label}
                  </button>
                ))}
              </div>
            </StepShell>
          )}
          {step === 'done' && (
            <div className="grid h-full place-items-center text-center">
              <div>
                <div className="relative mx-auto mb-4 grid size-32 place-items-center">
                  <span className="ripple-ring text-sage/40" />
                  <span className="ripple-ring text-sage/30" style={{ animationDelay: '-1.5s' }} />
                  <span className="text-6xl anim-hop">🎉</span>
                </div>
                <h1 className="text-3xl font-bold tracking-tight">You're all set!</h1>
                <p className="mt-2 text-muted">
                  Add your first routine or to-do with ＋. Keep it to a few that matter.
                </p>
                <Button className="mt-8 w-full" onClick={enterApp}>
                  Let's go 🌿
                </Button>
              </div>
            </div>
          )}
        </div>
        {step !== 'welcome' && step !== 'done' && (
          <div className="flex gap-2 pb-safe pt-2 sm:pb-5">
            {idx > (onboarding ? 1 : 0) && (
              <Button variant="outline" onClick={() => go(-1)}>
                Back
              </Button>
            )}
            {step === 'family' ? (
              <Button className="flex-1" disabled={busy} onClick={finish}>
                {drafts.some((d) => d.name.trim()) ? 'Done' : 'Skip for now'}
              </Button>
            ) : (
              <Button
                className="flex-1"
                disabled={step === 'you' && !name.trim()}
                onClick={() => go(1)}
              >
                Next
              </Button>
            )}
          </div>
        )}
      </div>
      {tour && <Tour onClose={() => setTour(false)} finishLabel="Got it" />}
    </div>
  )
}

function StepShell({
  emoji,
  title,
  sub,
  children,
}: {
  emoji: string
  title: string
  sub: string
  children: React.ReactNode
}) {
  return (
    <div>
      <div className="mb-3 inline-block py-1 text-4xl leading-none anim-wiggle [animation-iteration-count:1]">
        {emoji}
      </div>
      <h1 className="text-[26px] font-bold leading-tight tracking-[-0.2px]">{title}</h1>
      <p className="mb-5 mt-1 text-sm text-muted">{sub}</p>
      {children}
    </div>
  )
}

function Welcome({ onStart, onTour }: { onStart: () => void; onTour: () => void }) {
  // back from Google's page: reopen Google mode to finish
  const [google, setGoogle] = useState(
    () => peekResume() === 'turnOn' || (!peekResume() && !!peekRedirectError()),
  )
  // an opened invite link (or back from Google mid-join): joining is the main action
  const invite = familyConfigured() ? pendingInvite() : null
  const [join, setJoin] = useState(() => peekResume() === 'join' || !!invite)
  useEffect(() => prepareGoogle(), [])
  return (
    <div className="grid h-full place-items-center text-center">
      <div className="w-full">
        <img
          src="/favicon.svg"
          alt=""
          className="mx-auto mb-5 size-20 rounded-[26px] shadow-[0_14px_34px_#47765b44] anim-hop [animation-iteration-count:2]"
        />
        <h1 className="text-[34px] font-bold leading-tight tracking-[-0.6px]">
          Welcome to <span className="shimmer-text">DayNest</span>
        </h1>
        <p className="mt-2 text-muted">Your day, habits and family. 🌿</p>

        <div className="mt-7 grid gap-2.5 text-left">
          {invite && (
            <ModeButton
              icon={<IconJoin />}
              title={invite.n ? `Join ${invite.n}’s family` : 'Join a family'}
              points={['Your own Google account', 'Same family data']}
              onClick={() => setJoin(true)}
            />
          )}
          <ModeButton
            icon={<IconPhone />}
            title="Phone mode"
            points={['Just this phone', 'No sign-in']}
            onClick={onStart}
          />
          {googleConfigured() && (
            <ModeButton
              icon={<IconCloud />}
              title="Google mode"
              points={['Sign in with Google', 'Encrypted backup', 'More phones']}
              onClick={() => setGoogle(true)}
            />
          )}
        </div>
        <button
          type="button"
          onClick={onTour}
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-sage-ink"
        >
          <IconPlay className="text-lg" /> 30-second tour
        </button>
        {familyConfigured() && !invite && (
          <button
            type="button"
            onClick={() => setJoin(true)}
            className="mt-1 flex w-full items-center justify-center gap-1.5 text-sm font-semibold text-sage-ink"
          >
            <IconJoin className="text-lg" /> Have an invite? Join a family
          </button>
        )}
        {googleConfigured() && (
          <p className="mt-1 text-[11px] text-muted">Change mode anytime in Settings</p>
        )}
        {join && <JoinFlow onClose={() => setJoin(false)} />}
        {/* Google: an existing family copy opens straight into the app; a new one continues setup */}
        {google && (
          <CloudFlow
            restore
            onDone={(kind) => kind === 'created' && onStart()}
            onClose={() => setGoogle(false)}
          />
        )}
      </div>
    </div>
  )
}

function ModeButton({
  icon,
  title,
  points,
  onClick,
}: {
  icon: ReactNode
  title: string
  points: string[]
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-3 rounded-[18px] border border-line bg-surface p-3.5 text-left shadow-sm transition active:scale-[.98]"
    >
      <span
        aria-hidden
        className="grid size-12 shrink-0 place-items-center rounded-2xl bg-sage-soft text-[26px] text-sage-ink"
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <b className="block text-[16px]">{title}</b>
        <span className="block text-xs text-muted">{points.join(' · ')}</span>
      </span>
      <span className="text-lg text-muted">›</span>
    </button>
  )
}
