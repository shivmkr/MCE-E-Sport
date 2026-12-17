import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Gamepad2, Loader2 } from 'lucide-react';
import LOGO_IMG from '../assets/images/mce_esport_logo_1797510737824.jpg';

export const BrandLogo: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [imgError, setImgError] = useState(false);
  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl overflow-hidden bg-[#080B14] border border-[#8B5CF6]/55 ring-1 ring-white/10 flex items-center justify-center shadow-[0_0_18px_rgba(139,92,246,0.5)] shrink-0">
        {!imgError ? (
          <img
            src={LOGO_IMG}
            alt="MCE E-Sport logo"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover scale-[1.15]"
          />
        ) : (
          <Gamepad2 className="w-5 h-5 text-[#A78BFA]" aria-hidden="true" />
        )}
      </span>
      <span className="font-display text-lg sm:text-xl font-bold uppercase tracking-wide text-white leading-none">
        MCE{' '}
        <span className="bg-gradient-to-r from-[#A78BFA] via-[#8B5CF6] to-[#3B82F6] bg-clip-text text-transparent font-bold tracking-wider">
          E-Sport
        </span>
      </span>
    </span>
  );
};

export const ButtonSpinner: React.FC<{
  loading: boolean;
  children: React.ReactNode;
}> = ({ loading, children }) => (
  <span className="relative inline-flex items-center justify-center">
    <span className={loading ? 'opacity-0 inline-flex items-center gap-2' : 'inline-flex items-center gap-2'}>
      {children}
    </span>
    {loading && (
      <span className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
        <Loader2 className="w-4 h-4 animate-spin text-white" />
      </span>
    )}
  </span>
);

export const CopyButton: React.FC<{
  value: string;
  label?: string;
  className?: string;
}> = ({ value, label = 'Copy value', className = '' }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!value || value === 'N/A') return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        onClick={handleCopy}
        aria-label={copied ? 'Copied' : label}
        className={`btn-icon min-w-[36px] min-h-[36px] p-1.5 rounded-lg ${
          copied ? 'btn-is-success' : ''
        } ${className}`}
      >
        {copied ? (
          <Check className="w-3.5 h-3.5 text-white badge-pop-in" />
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )}
      </button>
      {copied && (
        <span
          role="status"
          className="absolute -top-8 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-[#22C55E] text-[#080B14] text-[10px] font-bold whitespace-nowrap shadow-md badge-pop-in pointer-events-none"
        >
          Copied
        </span>
      )}
    </span>
  );
};

export const CountUpNumber: React.FC<{
  value: number;
  prefix?: string;
  suffix?: string;
  durationMs?: number;
}> = ({ value, prefix = '', suffix = '', durationMs = 700 }) => {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [display, setDisplay] = useState(value);
  const hasAnimatedRef = useRef(false);

  useEffect(() => {
    const el = ref.current;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!el || reduced || value === 0 || hasAnimatedRef.current) {
      setDisplay(value);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting || hasAnimatedRef.current) return;
        hasAnimatedRef.current = true;
        observer.disconnect();
        const start = performance.now();
        const step = (now: number) => {
          const progress = Math.min(1, (now - start) / durationMs);
          const eased = 1 - Math.pow(1 - progress, 3);
          setDisplay(Math.round(value * eased));
          if (progress < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      },
      { threshold: 0.25 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [value, durationMs]);

  return (
    <span ref={ref} className="tabular-nums">
      {prefix}
      {display.toLocaleString('en-IN')}
      {suffix}
    </span>
  );
};

export const ScrollReveal: React.FC<{
  children: React.ReactNode;
  delayMs?: number;
  className?: string;
}> = ({ children, delayMs = 0, className = '' }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  });

  useEffect(() => {
    if (visible) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div
      ref={ref}
      data-visible={visible ? 'true' : 'false'}
      style={delayMs ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`scroll-reveal ${className}`}
    >
      {children}
    </div>
  );
};
