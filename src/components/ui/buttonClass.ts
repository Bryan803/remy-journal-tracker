// Plain (non-'use client') module: a pure class-string helper with no client runtime, so BOTH
// Server and Client Components can import it. Keeping it out of the 'use client' Button module
// is required — calling a function exported from a client module inside a Server Component throws
// at request time in production (it only looks fine in dev).

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--primary)] text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)] focus:ring-[var(--ring)]',
  secondary:
    'border border-[var(--border)] bg-[var(--secondary)] text-[var(--secondary-foreground)] hover:bg-[var(--muted)] focus:ring-[var(--ring)]',
  ghost:
    'bg-transparent text-[var(--primary-text)] shadow-none hover:bg-[var(--primary-soft)] focus:ring-[var(--ring)]',
  danger:
    // Tinted, not solid: solid pink/red with white text was unreadable on the dark themes.
    'border border-[color:color-mix(in_srgb,var(--danger)_45%,transparent)] bg-[var(--danger-soft)] text-[var(--danger)] hover:brightness-110 focus:ring-[var(--danger)]',
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: 'min-h-11 px-3 py-2 text-sm',
  md: 'min-h-11 px-4 py-2 text-sm',
  lg: 'min-h-12 px-6 py-3 text-base',
  icon: 'h-11 w-11 p-0 text-sm',
};

const baseClass = `
  inline-flex items-center justify-center gap-2
  font-medium rounded-xl
  shadow-sm transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] [@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:shadow-md active:translate-y-0 active:scale-[0.98] active:shadow-sm
  focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-[var(--background)]
  disabled:opacity-50 disabled:cursor-not-allowed
`;

/**
 * buttonClass — the Button's visual classes without the <button> element, so a `<Link>` or `<a>`
 * can look identical to a Button (plan rule 1). Ghost size="icon" needs an explicit aria-label.
 */
export function buttonClass(
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'md',
  { fullWidth = false, className = '' }: { fullWidth?: boolean; className?: string } = {}
): string {
  return `${baseClass} ${variantStyles[variant]} ${sizeStyles[size]} ${fullWidth ? 'w-full' : ''} ${className}`;
}
