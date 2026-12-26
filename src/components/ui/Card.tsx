import { HTMLAttributes, forwardRef } from 'react';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
  hover?: boolean;
}

const paddingStyles = {
  none: '',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-6',
};

export const Card = forwardRef<HTMLDivElement, CardProps>(
  (
    { padding = 'md', hover = false, className = '', children, ...props },
    ref
  ) => {
    return (
      <div
        ref={ref}
        className={`
          bg-[var(--card)] text-[var(--card-foreground)]
          border border-[var(--border)]
          min-w-0 rounded-[1.25rem] shadow-[0_10px_30px_rgb(48_61_52_/_0.06)]
          shadow-[inset_0_1px_0_rgb(255_255_255_/_0.04),0_10px_30px_rgb(48_61_52_/_0.06)]
          ${paddingStyles[padding]}
          ${hover ? 'hover:-translate-y-0.5 hover:shadow-[0_16px_40px_rgb(48_61_52_/_0.14)] hover:border-[var(--ring)] transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]' : ''}
          ${className}
        `}
        {...props}
      >
        {children}
      </div>
    );
  }
);

Card.displayName = 'Card';
