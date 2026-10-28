'use client';

import { Fragment, ReactNode, useEffect } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const sizeStyles = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
};

export function Modal({
  isOpen,
  onClose,
  title,
  children,
  size = 'md',
}: ModalProps) {
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleEscape);
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = 'unset';
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const modalContent = (
    <Fragment>
      <div
        className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
        <div
          className={`
            w-full ${sizeStyles[size]}
            border border-[var(--border)] bg-[var(--card)]
            max-h-[calc(100dvh-2rem)] overflow-y-auto
            rounded-3xl shadow-[0_24px_70px_rgb(28_41_33_/_0.3)]
            transform transition-all
          `}
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? 'modal-title' : undefined}
          onClick={(e) => e.stopPropagation()}
        >
          {title && (
            <div className="flex items-center justify-between border-b border-[var(--border)] px-6 py-4">
              <h2
                id="modal-title"
                className="font-sans-ui text-lg font-semibold text-[var(--foreground)]"
              >
                {title}
              </h2>
              <button
                onClick={onClose}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                aria-label="Close modal"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>
          )}

          <div className="p-6">{children}</div>
        </div>
      </div>
    </Fragment>
  );

  if (typeof window === 'undefined') return null;

  return createPortal(modalContent, document.body);
}

function CloseIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M6 18L18 6M6 6l12 12"
      />
    </svg>
  );
}

interface ModalFooterProps {
  children: ReactNode;
  /** Destructive action, pinned to the left of the footer, apart from Cancel/primary (plan rule 1). */
  danger?: ReactNode;
  className?: string;
}

export function ModalFooter({ children, danger, className = '' }: ModalFooterProps) {
  return (
    <div
      className={`mt-4 -mx-6 -mb-6 flex flex-wrap items-center gap-3 rounded-b-3xl border-t border-[var(--border)] bg-[var(--secondary)] px-6 py-4 ${danger ? 'justify-between' : 'justify-end'} ${className}`}
    >
      {danger && <div className="flex items-center gap-3">{danger}</div>}
      <div className="flex items-center gap-3">{children}</div>
    </div>
  );
}
