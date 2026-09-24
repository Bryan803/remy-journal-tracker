'use client';

import { Children, isValidElement, useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode, type SelectHTMLAttributes } from 'react';

type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children'> & { children: ReactNode };
type Choice = { value: string; label: string; disabled: boolean; group?: string };

function optionText(node: ReactNode): string {
  return Children.toArray(node).map((child) => typeof child === 'string' || typeof child === 'number' ? String(child) : isValidElement(child) ? optionText((child.props as { children?: ReactNode }).children) : '').join('');
}

function choicesFrom(children: ReactNode, group?: string): Choice[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement(child)) return [];
    const props = child.props as { children?: ReactNode; value?: string | number; disabled?: boolean; label?: string };
    if (child.type === 'optgroup') return choicesFrom(props.children, props.label);
    if (child.type !== 'option') return [];
    const label = optionText(props.children);
    return [{ value: String(props.value ?? label), label, disabled: Boolean(props.disabled), group }];
  });
}

export function Select({ children, value, defaultValue, onChange, name, id, className = '', disabled, 'aria-label': ariaLabel, 'aria-describedby': describedBy }: Props) {
  const options = choicesFrom(children);
  const [localValue, setLocalValue] = useState(String(defaultValue ?? options[0]?.value ?? ''));
  const selected = String(value ?? localValue);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === selected));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(selectedIndex);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const search = useRef({ text: '', time: 0 });
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, listId]);

  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    setLocalValue(option.value);
    onChange?.({ target: { value: option.value }, currentTarget: { value: option.value } } as ChangeEvent<HTMLSelectElement>);
    setOpen(false);
    buttonRef.current?.focus();
  };
  const move = (direction: number) => {
    let index = open ? active : selectedIndex;
    for (let count = 0; count < options.length; count += 1) {
      index = (index + direction + options.length) % options.length;
      if (!options[index].disabled) { setActive(index); break; }
    }
    setOpen(true);
  };

  return <div ref={rootRef} className="relative min-w-0">
    {name && <input type="hidden" name={name} value={selected} />}
    <button ref={buttonRef} type="button" id={id} role="combobox" aria-label={ariaLabel} aria-describedby={describedBy} aria-expanded={open} aria-controls={listId} aria-activedescendant={open ? `${listId}-${active}` : undefined} aria-haspopup="listbox" disabled={disabled} className={`${className} flex min-h-11 min-w-0 items-center justify-between gap-2 text-left`} onClick={() => { setActive(selectedIndex); setOpen(!open); }} onKeyDown={(event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); move(event.key === 'ArrowDown' ? 1 : -1); }
      else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); setActive(event.key === 'Home' ? 0 : options.length - 1); setOpen(true); }
      else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (open) choose(active); else { setActive(selectedIndex); setOpen(true); } }
      else if (event.key === 'Escape' && open) { event.preventDefault(); setOpen(false); }
      else if (event.key.length === 1 && /\S/.test(event.key)) { const now = Date.now(); search.current.text = `${now - search.current.time < 700 ? search.current.text : ''}${event.key.toLowerCase()}`; search.current.time = now; const index = options.findIndex((option) => !option.disabled && option.label.toLowerCase().startsWith(search.current.text)); if (index >= 0) { setActive(index); setOpen(true); } }
    }}><span className="truncate">{options[selectedIndex]?.label ?? ''}</span><span aria-hidden="true">⌄</span></button>
    {open && <div id={listId} role="listbox" className="absolute left-0 top-full z-[60] mt-1 max-h-64 min-w-full overflow-auto rounded-xl border border-[var(--border)] bg-[var(--card)] p-1 shadow-lg">
      {options.map((option, index) => <div key={`${option.value}-${index}`} id={`${listId}-${index}`} role="option" aria-label={option.label} aria-selected={option.value === selected} aria-disabled={option.disabled || undefined} onMouseEnter={() => setActive(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(index)} className={`min-h-11 cursor-pointer rounded-lg px-3 py-2 text-sm ${active === index ? 'bg-[var(--secondary)]' : ''} ${option.disabled ? 'opacity-50' : ''}`}>{option.group && (index === 0 || options[index - 1].group !== option.group) && <span className="block text-xs font-semibold text-[var(--muted-foreground)]">{option.group}</span>}{option.label}</div>)}
    </div>}
  </div>;
}
