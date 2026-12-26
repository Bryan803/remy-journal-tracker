/** A 24px outline icon: one round-capped 2px path drawn in the current text color. */
export function strokeIcon(d: string) {
  return function StrokeIcon({ className }: { className?: string }) {
    return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} /></svg>;
  };
}

export const ChevronLeftIcon = strokeIcon('M15 19l-7-7 7-7');
export const ChevronRightIcon = strokeIcon('M9 5l7 7-7 7');
export const CloseIcon = strokeIcon('M6 18L18 6M6 6l12 12');
export const CheckIcon = strokeIcon('M5 13l4 4L19 7');
export const PlusIcon = strokeIcon('M12 4v16m8-8H4');
