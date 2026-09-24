'use client';

import { Select } from '@/components/ui/Select';

import { useMemo, useState, useTransition } from 'react';
import { deletePlannerLogTemplate, savePlannerLogTemplate, setPlannerWeekdayDefault } from '@/actions/planner';
import { Button, Card } from '@/components/ui';
import type { PlannerLogField, PlannerLogFieldType, PlannerLogTemplate, PlannerLogWeekdayDefault } from '@/types/planner';

const fieldTypes: Array<{ value: PlannerLogFieldType; label: string }> = [
  { value: 'short_text', label: 'Short text' }, { value: 'long_text', label: 'Long text' },
  { value: 'number', label: 'Signed number' }, { value: 'time', label: 'Time' },
  { value: 'checkbox', label: 'Checkbox' }, { value: 'rating', label: '1–5 rating' },
  { value: 'single_choice', label: 'Single choice' },
];
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function PlannerTemplateManager({ initialTemplates, initialDefaults }: { initialTemplates: PlannerLogTemplate[]; initialDefaults: PlannerLogWeekdayDefault[] }) {
  const [templates, setTemplates] = useState(initialTemplates);
  const [defaults, setDefaults] = useState(initialDefaults);
  const [selectedId, setSelectedId] = useState(initialTemplates[0]?.id ?? 'new');
  const selected = templates.find((item) => item.id === selectedId);
  const [nameDraft, setNameDraft] = useState(selected?.name ?? '');
  const [fieldsDraft, setFieldsDraft] = useState<PlannerLogField[]>(selected?.fields ?? []);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [dragged, setDragged] = useState<number | null>(null);

  const choose = (id: string) => {
    setSelectedId(id); const template = templates.find((item) => item.id === id);
    setNameDraft(template?.name ?? ''); setFieldsDraft(template?.fields ?? []); setError(null); setNotice(null);
  };
  const updateField = (index: number, patch: Partial<PlannerLogField>) => setFieldsDraft((items) => items.map((item, current) => current === index ? { ...item, ...patch } : item));
  const moveField = (index: number, direction: -1 | 1) => setFieldsDraft((items) => {
    const nextIndex = index + direction; if (nextIndex < 0 || nextIndex >= items.length) return items;
    const next = [...items]; [next[index], next[nextIndex]] = [next[nextIndex], next[index]]; return next;
  });
  const addField = () => setFieldsDraft((items) => [...items, { id: crypto.randomUUID(), label: 'New field', type: 'short_text' }]);
  const save = () => startTransition(async () => {
    setError(null); setNotice(null);
    const result = await savePlannerLogTemplate(selected?.id ?? null, nameDraft, fieldsDraft);
    if (result.error || !result.data) { setError(result.error ?? 'Could not save template.'); return; }
    setTemplates((items) => [...items.filter((item) => item.id !== result.data!.id), result.data!].sort((a, b) => a.name.localeCompare(b.name)));
    setSelectedId(result.data.id); setNotice('Template saved. Historical logs keep their snapshots.');
  });
  const remove = () => selected && window.confirm(`Delete “${selected.name}”? Existing daily logs keep their snapshots.`) && startTransition(async () => {
    const result = await deletePlannerLogTemplate(selected.id);
    if (result.error) { setError(result.error); return; }
    const next = templates.filter((item) => item.id !== selected.id); setTemplates(next); choose(next[0]?.id ?? 'new');
  });

  const defaultByDay = useMemo(() => new Map(defaults.map((item) => [item.weekday, item.template_id])), [defaults]);
  return <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
    <aside><Card padding="sm"><Button fullWidth variant="secondary" onClick={() => choose('new')}>New template</Button><div className="mt-3 space-y-1">{templates.map((template) => <button key={template.id} type="button" onClick={() => choose(template.id)} className={`min-h-11 w-full rounded-xl px-3 text-left text-sm font-semibold ${selectedId === template.id ? 'bg-[var(--primary-soft)] text-[var(--primary)]' : 'hover:bg-[var(--secondary)]'}`}>{template.name}</button>)}</div></Card></aside>
    <div className="space-y-6"><Card padding="lg"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm font-semibold text-[var(--accent)]">Template fields</p><h2 className="mt-1 text-xl font-semibold">{selected ? `Edit ${selected.name}` : 'Create a template'}</h2></div>{selected && <Button variant="danger" onClick={remove} disabled={pending}>Delete</Button>}</div><label className="mt-5 block text-sm font-semibold">Template name<input className="planner-input mt-1" value={nameDraft} maxLength={80} onChange={(event) => setNameDraft(event.target.value)} /></label><div className="mt-5 space-y-3">{fieldsDraft.map((field, index) => <div key={field.id} draggable onDragStart={() => setDragged(index)} onDragOver={(event) => event.preventDefault()} onDrop={() => { if (dragged === null || dragged === index) return; setFieldsDraft((items) => { const next = [...items]; const [item] = next.splice(dragged, 1); next.splice(index, 0, item); return next; }); setDragged(null); }} className="rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-3"><div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto]"><label className="text-xs font-semibold">Label<input className="planner-input mt-1" value={field.label} onChange={(event) => updateField(index, { label: event.target.value })} /></label><label className="text-xs font-semibold">Type<Select className="planner-input mt-1" value={field.type} onChange={(event) => updateField(index, { type: event.target.value as PlannerLogFieldType, options: event.target.value === 'single_choice' ? field.options ?? ['Option 1'] : undefined })}>{fieldTypes.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</Select></label><div className="flex items-end gap-1"><button type="button" onClick={() => moveField(index, -1)} disabled={index === 0} aria-label={`Move ${field.label} up`} className="h-11 w-11 rounded-xl border border-[var(--border)]">↑</button><button type="button" onClick={() => moveField(index, 1)} disabled={index === fieldsDraft.length - 1} aria-label={`Move ${field.label} down`} className="h-11 w-11 rounded-xl border border-[var(--border)]">↓</button><button type="button" onClick={() => setFieldsDraft((items) => items.filter((_, current) => current !== index))} aria-label={`Remove ${field.label}`} className="h-11 w-11 rounded-xl text-[var(--danger)]">×</button></div></div>{field.type === 'single_choice' && <label className="mt-3 block text-xs font-semibold">Choices, one per line<textarea className="planner-input mt-1 resize-y" rows={3} value={(field.options ?? []).join('\n')} onChange={(event) => updateField(index, { options: event.target.value.split('\n').filter(Boolean) })} /></label>}<label className="mt-2 flex min-h-11 items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={Boolean(field.required)} onChange={(event) => updateField(index, { required: event.target.checked })} /> Required</label></div>)}{!fieldsDraft.length && <p className="rounded-xl border border-dashed border-[var(--border)] p-5 text-center text-sm text-[var(--muted-foreground)]">No fields yet. Add the first prompt below.</p>}</div><div className="mt-4 flex flex-wrap gap-2"><Button variant="secondary" onClick={addField}>Add field</Button><Button isLoading={pending} onClick={save}>Save template</Button></div>{error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}{notice && <p role="status" className="mt-3 text-sm text-[var(--success)]">{notice}</p>}</Card>
      <Card padding="lg"><h2 className="text-lg font-semibold">Weekday defaults</h2><p className="mt-1 text-sm text-[var(--muted-foreground)]">New daily logs use the selected template for each weekday. A started log keeps its own snapshot.</p><div className="mt-4 grid gap-3 sm:grid-cols-2">{weekdays.map((day, weekday) => <label key={day} className="text-sm font-semibold">{day}<Select className="planner-input mt-1" value={defaultByDay.get(weekday) ?? ''} onChange={(event) => { const templateId = event.target.value; startTransition(async () => { const result = await setPlannerWeekdayDefault(weekday, templateId); if (result.error) setError(result.error); else if (result.data) setDefaults((items) => [...items.filter((item) => item.weekday !== weekday), result.data!]); }); }}>{templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</Select></label>)}</div></Card>
    </div>
  </div>;
}
