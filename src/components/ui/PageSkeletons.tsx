import type { ReactNode } from 'react';
import { SkeletonBlock as Block, SkeletonCard as Card, SkeletonLine as Line, SkeletonPage as Page, SkeletonRow as Row, SkeletonText as Text } from './Skeleton';

// Placeholder fill for blocks that sit on the dark hero band.
const onHero = 'bg-[var(--hero-foreground)]/15';

const standard = 'mx-auto w-full px-1 py-3 sm:px-2 sm:py-6';

// `full`: the action is a full-width button on phones (journal New, settings Add …); `inline`: a button group that stays compact.
function Heading({ action = false, wrap = false }: { action?: false | 'inline' | 'full'; wrap?: boolean | 'mobile' }) {
  return <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div className="min-w-0 flex-1"><Text className="h-9" bar="w-48" /><Text className="mt-2 h-5" bar="w-80" />{wrap && <Text className={`h-5 ${wrap === 'mobile' ? 'sm:hidden' : ''}`} bar="w-52" />}</div>{action === 'full' && <Block className="h-11 w-full shrink-0 sm:w-32" />}{action === 'inline' && <div className="flex shrink-0 gap-2"><Block className="h-11 w-24" /><Block className="h-11 w-20" /></div>}</div>;
}

function Back({ w = 'w-32' }: { w?: string }) { return <Block className={`h-11 ${w}`} />; }
function Rows({ count = 3 }: { count?: number }) { return <div className="divide-y divide-[var(--border)]">{Array.from({ length: count }, (_, i) => <Row key={i} />)}</div>; }
function Field() { return <div><Line className="mb-2 w-28" /><Block className="h-11 w-full" /></div>; }
function Calendar() { return <Card className="p-6"><Line className="w-36" /><Block className="mt-2 h-7 w-60" /><div className="mt-6 flex justify-between"><Block className="h-11 w-11" /><Block className="h-11 w-32" /><Block className="h-11 w-11" /></div><div className="mt-4 grid grid-cols-7 gap-1.5">{Array.from({ length: 35 }, (_, i) => <Block key={i} className="aspect-square" />)}</div></Card>; }
function HabitGroups() { return <Card className="p-6"><div className="mb-4 flex items-center justify-between gap-3"><Block className="h-7 w-40" /><Block className="h-6 w-12" /></div>{[0, 1].map(i => <div key={i} className="border-t border-[var(--border)] py-3"><Line className="mb-2 w-28" /><Rows count={2} /></div>)}</Card>; }
function TasksCard() { return <Card className="p-6"><Block className="h-7 w-32" /><Rows count={2} /><Block className="mt-3 h-11 w-full" /></Card>; }

export function HomeSkeleton() {
  return <Page className={`${standard} max-w-6xl`}>
    <div className="rounded-3xl bg-[var(--hero)] px-6 py-6 sm:px-8"><div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div className="min-w-0 max-w-2xl flex-1"><Text className="mb-2 h-5" bar={`w-40 ${onHero}`} /><Text className="h-[2.0625rem] sm:h-[2.40625rem]" bar={`w-full ${onHero}`} /><Text className="h-[2.0625rem] sm:h-[2.40625rem]" bar={`w-2/3 ${onHero}`} /><Text className="mt-2 h-4" bar={`w-28 ${onHero}`} /><Text className="mt-3 h-5" bar={`w-44 ${onHero}`} /></div><Block className={`h-11 w-36 shrink-0 ${onHero}`} /></div></div>
    <div className="mt-6 space-y-6 xl:hidden"><HabitGroups /><TasksCard /><Calendar /><TasksCard /></div>
    <div className="mt-6 hidden gap-6 xl:grid xl:grid-cols-[minmax(0,1.6fr)_minmax(22rem,1fr)]"><div className="space-y-6"><HabitGroups /><TasksCard /></div><div className="space-y-6"><TasksCard /><Calendar /></div></div>
  </Page>;
}

// Mirrors PlannerWorkspace + PlannerSchedule: a week grid from md (time gutter + seven day columns, all-day row),
// the selected day only below md, and the 64px hour rows filling the same capped scroll height.
const hourLines = { backgroundImage: 'repeating-linear-gradient(to bottom, transparent 0, transparent 63px, var(--border) 64px)' };

export function PlannerSkeleton() {
  return <Page className="mx-auto w-full max-w-[112rem] py-1 sm:py-3">
    <Card className="mb-4 rounded-2xl p-3 sm:p-4"><div className="flex flex-wrap items-center gap-2"><Text className="mr-1 h-8 sm:h-9" bar="w-28" /><Block className="h-11 w-44" /><Block className="h-11 w-20" /><Block className="h-[3.375rem] w-32" /><div className="ml-auto flex gap-2"><Block className="h-11 w-11" /><Block className="h-11 w-11 sm:w-32" /></div></div></Card>
    <div className="mb-3 grid grid-cols-7 gap-1 xl:hidden">{Array.from({ length: 7 }, (_, i) => <Block key={i} className="h-[3.9375rem]" />)}</div>
    <Block className="mb-3 h-11 w-full xl:hidden" />
    <div className="grid min-w-0 gap-4 xl:grid-cols-[17rem_minmax(0,1fr)]">
      <div className="hidden space-y-3 xl:block">{[1, 2, 3, 2].map((rows, i) => <Card key={i} className="rounded-2xl p-4"><Line className="mb-3 w-28" />{Array.from({ length: rows }, (_, r) => <Block key={r} className="mt-2 h-11 w-full" />)}</Card>)}</div>
      <div className="min-w-0 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)]">
        <div className="hidden min-h-14 grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b border-[var(--border)] md:grid"><div className="border-r border-[var(--border)]" />{Array.from({ length: 7 }, (_, i) => <div key={i} className="flex flex-col items-center justify-center gap-1.5 border-r border-[var(--border)] last:border-r-0"><Line className="h-3 w-8" /><Line className="h-4 w-5" /></div>)}</div>
        <div className="hidden min-h-10 grid-cols-[3.5rem_minmax(0,1fr)] border-b border-[var(--border)] md:grid"><div className="border-r border-[var(--border)]" /></div>
        <div className="grid min-h-11 grid-cols-[3.25rem_minmax(0,1fr)] border-b border-[var(--border)] md:hidden"><div className="border-r border-[var(--border)]" /><div className="flex items-center px-2"><Line className="h-3 w-24" /></div></div>
        <div className="grid h-[62vh] grid-cols-[3.25rem_minmax(0,1fr)] overflow-hidden md:h-[min(68vh,50rem)] md:grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]">
          <div className="space-y-12 border-r border-[var(--border)] px-2 pt-1">{Array.from({ length: 13 }, (_, i) => <Line key={i} className="h-3 w-8" />)}</div>
          {Array.from({ length: 7 }, (_, i) => <div key={i} style={hourLines} className={`border-r border-[var(--border)] last:border-r-0 ${i > 0 ? 'hidden md:block' : ''}`} />)}
        </div>
      </div>
    </div>
  </Page>;
}

export function TasksSkeleton() {
  return <Page className="mx-auto w-full max-w-4xl py-3 sm:py-6"><div className="space-y-4"><div className="flex h-11 items-center justify-between"><Text className="h-8" bar="w-20" /><Block className="h-11 w-11" /></div><Card className="flex h-[3.375rem] items-center gap-3 rounded-2xl py-1 pl-3 pr-1"><Block className="h-5 w-5" /><Line className="flex-1 sm:max-w-48" /><Block className="ml-auto h-11 w-16" /></Card><Card className="rounded-2xl px-1.5 py-1 sm:px-2.5"><Rows count={5} /></Card><Block className="h-11 w-32" /></div></Page>;
}

export function TaskHistorySkeleton() {
  return <Page className="mx-auto max-w-4xl py-6"><Back w="w-20" /><div className="rounded-3xl bg-[var(--card)] p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><Text className="h-9" bar="w-44" /><Text className="mt-2 h-5" bar="w-72" /></div><div className="flex gap-2"><Block className="h-11 w-20" /><Block className="h-11 w-20" /></div></div>
    <div className="my-5 flex flex-wrap gap-2">{['w-14', 'w-20', 'w-28', 'w-20'].map(w => <Block key={w} className={`h-11 ${w}`} />)}</div>
    <div className="mt-6 grid gap-6 lg:grid-cols-2">{[0, 1].map(i => <div key={i}><Text className="mb-3 h-5" bar="w-24" /><div className="space-y-2">{[0, 1, 2].map(r => <Block key={r} className="h-[4.5rem] w-full rounded-2xl" />)}</div></div>)}</div>
  </div></Page>;
}

export function HabitsSkeleton() {
  const group = (cards: number) => <Card className="rounded-2xl"><div className="flex items-center gap-2.5 px-4 pb-2 pt-4"><Block className="h-2.5 w-2.5 rounded-full" /><Text className="h-6" bar="w-40" /><Line className="ml-auto h-3 w-24" /></div><div className="grid grid-cols-1 gap-2 p-3 pt-1 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: cards }, (_, i) => <div key={i} className="min-h-24 rounded-2xl border border-[var(--border)] p-4"><Line className="w-2/3" /><Line className="mt-2 h-3 w-16" /></div>)}</div></Card>;
  return <Page className={`${standard} max-w-5xl`}>
    <div className="flex flex-wrap items-center gap-3"><Text className="h-9" bar="w-32" /><Line className="w-14" /><Block className="ml-auto h-11 w-28" /></div>
    <div className="mt-4 flex flex-wrap gap-2">{['w-16', 'w-32', 'w-36'].map(w => <Block key={w} className={`h-11 rounded-full ${w}`} />)}</div>
    <Card className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl p-2"><Block className="h-[3.25rem] w-full sm:w-72" /><div className="ml-auto flex flex-wrap gap-2"><Block className="h-[3.25rem] w-24" /><Block className="h-11 w-28" /><Block className="h-11 w-20" /></div></Card>
    <div className="mt-4 space-y-5">{group(2)}{group(6)}</div>
  </Page>;
}

export function HabitDetailSkeleton() {
  return <Page className={`${standard} max-w-5xl`}><div className="mb-6"><Back w="w-20" /></div><Card className="mb-8 rounded-3xl p-5 sm:p-7"><div className="mb-3 flex gap-2"><Block className="h-6 w-24" /><Block className="h-6 w-20" /></div><Heading action="inline" /></Card><div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-4">{[0, 1, 2, 3].map(i => <Card key={i} className="p-4"><Line className="mb-2 w-24" /><Block className="h-8 w-16" /></Card>)}</div><Calendar /><Card className="mt-8 p-6"><Block className="h-7 w-40" /><Line className="mt-3 w-2/3" /></Card></Page>;
}

export function HabitFormSkeleton({ edit = false }: { edit?: boolean }) {
  return <Page className="mx-auto max-w-2xl px-4 py-8">{edit && <Back w="w-36" />}<div className={`mb-8 ${edit ? 'mt-4' : ''}`}><Heading wrap={edit} /></div><div className="space-y-8"><div className="space-y-4"><Line className="h-6 w-36" />{[0, 1, 2].map(i => <div key={i}><Field />{i < 2 && <Line className="ml-auto mt-1 h-4 w-10" />}</div>)}</div><div className="space-y-4"><Line className="h-6 w-32" /><div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{Array.from({ length: 6 }, (_, i) => <Card key={i} className="p-4"><Row /></Card>)}</div></div><Field /><Block className="h-11 w-32" /></div></Page>;
}

export function JournalSkeleton() {
  return <Page className={`${standard} max-w-5xl`}><div className="mb-8"><Heading action="full" /></div><div className="space-y-5"><Card className="flex flex-col gap-3 rounded-2xl p-3 sm:flex-row"><Block className="h-[2.375rem] min-w-0 sm:flex-1" /><Block className="h-[2.375rem] w-36" /><Block className="h-[2.375rem] w-36" /><Block className="h-[2.375rem] w-full sm:w-28" /></Card><div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map(i => <Card key={i} className="rounded-2xl p-4"><Text className="h-5" bar="w-48" /><Text className="mt-2 h-5" bar="w-full" /><Text className="h-5" bar="w-2/3" /></Card>)}</div></div></Page>;
}

export function JournalEntrySkeleton({ edit = false }: { edit?: boolean }) {
  return <Page className="mx-auto max-w-3xl px-4 py-8"><div className="mb-6 flex items-center justify-between"><Back w="w-36" /><div className="flex gap-2"><Block className="h-11 w-11" /><Block className="h-11 w-16" /><Block className="h-11 w-11" /></div></div><Heading action="inline" /><Card className={`${edit ? 'mt-6' : 'mt-8'} rounded-3xl p-6 sm:p-9`}><div className={edit ? 'min-h-[24rem]' : 'min-h-48'}><Line className="mb-3 w-2/3" /><Line className="mb-3 w-full" /><Line className="w-4/5" /></div></Card>{edit && <Card className="mt-6 p-4"><Line className="w-28" /></Card>}</Page>;
}

export function NotesSkeleton() {
  return <Page className="mx-auto max-w-6xl pb-4"><div className="flex items-center justify-between gap-4 pt-1 sm:pt-2"><Block className="h-[2.125rem] w-28 lg:h-10" /><Block className="hidden h-11 w-32 lg:block" /></div><div className="mt-5 lg:mt-6"><div className="flex min-h-11 items-center"><Line className="h-3 w-28" /></div><Card className="mt-1 flex min-h-[3.875rem] flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl py-2 pl-4 pr-2"><Text className="h-10 w-full sm:h-5 sm:w-3/5" bar="w-full" /><Block className="h-11 w-36 shrink-0" /></Card></div><div className="mt-6 lg:mt-8 lg:grid lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]"><div className="grid content-start gap-3 lg:border-r lg:border-[var(--border)] lg:pr-5"><Block className="h-11 w-full" /><div className="flex gap-2"><Block className="h-11 w-14 rounded-full" /><Block className="h-11 w-24 rounded-full" /><Block className="h-11 w-24 rounded-full" /></div><Rows count={4} /></div><div className="hidden pt-1 lg:block lg:pl-8"><Text className="h-7" bar="w-64" /><Text className="mt-1 h-5" bar="w-72" /></div></div></Page>;
}

export function DaySkeleton() {
  const section = (lines: number) => <Card className="mb-6 p-6"><Text className="h-7" bar="w-48" />{Array.from({ length: lines }, (_, i) => <Text key={i} className="mt-3 h-5" bar={i ? 'w-1/2' : 'w-2/3'} />)}</Card>;
  return <Page className={`${standard} max-w-5xl`}>
    <div className="mb-6"><div className="flex items-center justify-between gap-3"><Block className="h-11 w-24" /><div className="flex gap-1"><Block className="h-11 w-11" /><Block className="h-11 w-11" /></div></div><div className="mt-4"><Text className="h-8 sm:h-9" bar="w-72" /><Text className="h-8 sm:hidden" bar="w-40" /><Text className="mt-1 h-5" bar="w-24" /></div></div>
    <div className="mb-6 rounded-[1.25rem] border border-transparent bg-[var(--hero)] p-6"><Text className="h-5" bar={`w-28 ${onHero}`} /><div className="mt-3 flex items-end gap-6"><Text className="h-9" bar={`w-24 ${onHero}`} /><Text className="h-7" bar={`w-12 ${onHero}`} /></div><div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[var(--hero-foreground)]/20 pt-4"><Block className={`h-11 w-40 ${onHero}`} /><Text className="h-5" bar={`w-52 ${onHero}`} /></div></div>
    <div className="mb-6"><HabitGroups /></div>
    <div className="mb-6"><TasksCard /></div>
    {section(1)}{section(1)}{section(2)}
  </Page>;
}

export function PrivateSkeleton() {
  return <Page className="mx-auto max-w-xl px-4 py-10"><Text className="h-9" bar="w-40" /><Text className="mt-2 h-5" bar="w-full" /><Text className="h-5" bar="w-3/4" /><Card className="mt-4 rounded-2xl p-5"><Line className="w-40" /><Line className="mt-3 w-full" /><Line className="mt-2 w-3/4" /><div className="mt-4 grid gap-3 sm:grid-cols-2"><Field /><Field /></div><Block className="mt-4 h-11 w-44" /></Card></Page>;
}

export function StatsSkeleton() {
  const panel = (title: string, body: ReactNode) => <Card className="rounded-3xl p-5 sm:p-6"><Text className="h-7" bar={title} />{body}</Card>;
  const details = <Block className="mt-5 h-12 w-full" />;
  return <Page className={`${standard} max-w-6xl`}>
    <div className="mb-6 rounded-3xl bg-[var(--hero)] px-5 py-6 sm:px-8 sm:py-7"><div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:items-center"><div><Text className="h-9" bar={`w-40 ${onHero}`} /><Text className="mt-2 h-5" bar={`w-48 ${onHero}`} /><Block className={`mt-4 h-12 w-28 ${onHero}`} /><Text className="mt-2 h-5" bar={`w-36 ${onHero}`} /></div><div className="flex flex-col items-center gap-2"><div className="flex h-44 w-44 items-center justify-center sm:h-48 sm:w-48"><div className="h-[72%] w-[72%] rounded-full border-[0.875rem] border-[var(--hero-foreground)]/15" /></div><Text className="h-4" bar={`w-40 ${onHero}`} /></div><div className="space-y-3"><Block className={`h-[3.375rem] w-full lg:ml-auto lg:max-w-64 ${onHero}`} /><div className="flex gap-2 lg:justify-end"><Block className={`h-11 w-28 ${onHero}`} /><Block className={`h-11 w-20 ${onHero}`} /></div></div></div></div>
    <Text className="mb-4 h-5" bar="w-72" />
    <div className="mb-8 grid grid-cols-1 gap-6 lg:grid-cols-[1.6fr_1fr_1fr] lg:items-start">
      {panel('w-48', <><Text className="mt-1 h-5" bar="w-56" /><Block className="mt-5 h-40 w-full" /><Line className="mt-3 h-3 w-64" />{details}</>)}
      {panel('w-40', <><div className="mt-5 grid grid-cols-7 gap-1.5">{Array.from({ length: 7 }, (_, i) => <div key={i} className="flex flex-col items-center"><Block className="h-28 w-full rounded-t-lg rounded-b-none" /><Line className="mt-2 h-3 w-6" /><Line className="mt-1 h-3 w-6" /></div>)}</div>{details}</>)}
      {panel('w-56', <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">{[0, 1].map(g => <div key={g}><Text className="h-5" bar="w-24" />{[0, 1, 2].map(i => <Text key={i} className="mt-2 h-5" bar="w-full" />)}</div>)}</div>)}
    </div>
    <div className="mb-8 grid gap-6 lg:grid-cols-2">{panel('w-48', <><Text className="mt-2 h-6" bar="w-2/3" /><div className="mt-4 grid grid-cols-7 gap-1.5">{Array.from({ length: 35 }, (_, i) => <Block key={i} className="aspect-square min-h-9 rounded-lg" />)}</div></>)}{panel('w-40', <><Text className="mt-2 h-5" bar="w-1/2" /><div className="mt-4 divide-y divide-[var(--border)]">{Array.from({ length: 6 }, (_, i) => <div key={i} className="flex justify-between py-2"><Text className="h-5" bar="w-40" /><Text className="h-5" bar="w-12" /></div>)}</div></>)}</div>
  </Page>;
}

export function SettingsSkeleton() {
  const row = (action: string | null, key: number) => <Card key={key} className="flex items-center justify-between gap-4 rounded-2xl p-5"><div className="flex min-w-0 items-center gap-4"><Block className="h-11 w-11 shrink-0 rounded-2xl" /><div><Text className="h-6" bar="w-32" /><Text className="mt-1 h-5" bar="w-56 sm:w-72" /></div></div>{action ? <Block className={`shrink-0 ${action}`} /> : <Block className="h-5 w-5 shrink-0" />}</Card>;
  const threshold = <Card className="rounded-2xl p-5"><div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0 max-w-xl flex-1"><Text className="h-6" bar="w-56" /><div className="mt-2">{['w-full', 'w-full', 'w-2/3'].map((w, i) => <Text key={i} className={`h-6 ${i === 2 ? 'sm:hidden' : ''}`} bar={w} />)}</div></div><Block className="h-11 w-full shrink-0 sm:w-32" /></div><Line className="mt-5 h-2 w-full" /><div className="mt-2 flex justify-between"><Line className="h-3 w-6" /><Line className="h-3 w-6" /><Line className="h-3 w-8" /></div></Card>;
  const timeZone = <Card className="rounded-2xl p-5"><Text className="h-6" bar="w-28" /><Text className="mt-2 h-6" bar="w-full sm:w-2/3" /><Block className="mt-4 h-11 w-full sm:max-w-md" /></Card>;
  return <Page className={`${standard} max-w-3xl`}><div className="mb-8"><Text className="h-9" bar="w-36" /><Text className="mt-2 h-5" bar="w-80" /></div><div className="space-y-4">{row('h-[9.375rem] w-24 sm:h-[3.25rem] sm:w-40', 0)}{threshold}{timeZone}{[3, 4, 5, 6, 7, 8].map(i => row(null, i))}</div></Page>;
}

export function SettingsSectionSkeleton({ kind = 'list' }: { kind?: 'list' | 'categories' | 'data' | 'planner' }) {
  return <Page className={`${standard} ${kind === 'planner' ? 'max-w-6xl' : 'max-w-3xl'}`}>
    {kind !== 'planner' && <div className="mb-5"><Back w="w-40" /></div>}
    <div className="mb-8"><Heading action={kind === 'list' ? 'full' : false} wrap={kind === 'categories' ? false : 'mobile'} /></div>
    {kind === 'planner' ? <><div className="space-y-4"><div><Text className="h-6" bar="w-32" /><Text className="mt-1 h-8" bar="w-52" /><Text className="mt-2 h-6" bar="w-full max-w-3xl" /></div><div className="grid gap-4 lg:grid-cols-2">{[0, 1].map(i => <Card key={i} className="p-5"><Text className="h-7" bar="w-40" /><Text className="mt-1 h-6" bar="w-full" /><Block className="mt-2 h-6 w-28 rounded-full" /><Block className="mt-4 h-20 w-full" /></Card>)}</div></div><div className="my-10 border-t border-[var(--border)]" /><div className="mb-6"><Text className="h-8" bar="w-52" /><Text className="mt-2 h-5" bar="w-full max-w-2xl" /></div><Card className="p-5"><Rows /></Card></> : kind === 'categories' ? <Card className="rounded-3xl p-4 sm:p-6"><Block className="h-11 w-full" /><Rows count={4} /></Card> : <div className="space-y-5">{[0, 1, 2].map(i => <Card key={i} className="rounded-3xl p-5 sm:p-6"><Block className="h-6 w-40" /><Line className="mt-3 w-full" /><Line className="mt-2 w-2/3" />{kind === 'data' && <Block className="mt-4 h-11 w-36" />}</Card>)}</div>}
  </Page>;
}

export function NeutralSkeleton() { return <Page className="mx-auto max-w-md p-5"><Line className="w-32" /></Page>; }
