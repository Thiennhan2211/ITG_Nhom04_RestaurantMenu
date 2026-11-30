import React, { useEffect, useRef, useState } from 'react';

export default function AnimatedDialog({ variant, titleId, onClose, children }) {
  const [closing, setClosing] = useState(false);
  const dialogRef = useRef(null);

  useEffect(() => {
    const opener = document.activeElement;
    const { body, documentElement } = document;
    const previousOverflow = body.style.overflow;
    const previousPadding = body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - (documentElement.clientWidth || window.innerWidth);
    if (scrollbarWidth > 0) {
      const padding = Number.parseFloat(getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${padding + scrollbarWidth}px`;
    }
    body.style.overflow = 'hidden';
    dialogRef.current?.focus({ preventScroll: true });

    return () => {
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPadding;
      opener?.focus({ preventScroll: true });
    };
  }, []);

  const requestClose = () => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      onClose();
    } else {
      setClosing(true);
    }
  };

  const handleKey = (event) => {
    if (event.key === 'Escape') requestClose();
    if (event.key !== 'Tab') return;
    const controls = [...event.currentTarget.querySelectorAll(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]'
    )];
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === event.currentTarget)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  return (
    <div className={`customer-dialog-overlay ${variant}-modal-overlay${closing ? ' is-closing' : ''}`}
      onMouseDown={event => { if (event.target === event.currentTarget) requestClose(); }}
      onAnimationEnd={event => {
        if (closing && event.target === event.currentTarget && event.animationName === 'dialog-fade-out') onClose();
      }}>
      <section
        ref={dialogRef}
        className={`customer-dialog-card ${variant}-modal-card`}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleKey}
        inert={closing}
      >
        {children(requestClose)}
      </section>
    </div>
  );
}
