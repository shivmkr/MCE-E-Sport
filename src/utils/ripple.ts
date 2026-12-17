const RIPPLE_SELECTOR =
  '.btn-esports-primary, .btn-glass, .btn-success, .btn-danger, .btn-icon';

let initialized = false;

export function initButtonRipples(): () => void {
  if (initialized || typeof document === 'undefined') {
    return () => {};
  }
  initialized = true;

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const target = event.target as HTMLElement | null;
    const button = target?.closest(RIPPLE_SELECTOR) as HTMLElement | null;
    if (!button || button.hasAttribute('disabled') || button.getAttribute('data-loading') === 'true') {
      return;
    }

    const rect = button.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const size = Math.max(rect.width, rect.height) * 1.15;
    const x = event.clientX ? event.clientX - rect.left : rect.width / 2;
    const y = event.clientY ? event.clientY - rect.top : rect.height / 2;

    const wave = document.createElement('span');
    wave.className = 'btn-ripple-wave';
    wave.setAttribute('aria-hidden', 'true');
    wave.style.width = `${size}px`;
    wave.style.height = `${size}px`;
    wave.style.left = `${x}px`;
    wave.style.top = `${y}px`;

    button.appendChild(wave);
    wave.addEventListener('animationend', () => wave.remove(), { once: true });
    setTimeout(() => {
      if (wave.parentNode) wave.remove();
    }, 600);
  };

  document.addEventListener('pointerdown', onPointerDown, { passive: true });
  return () => {
    document.removeEventListener('pointerdown', onPointerDown);
    initialized = false;
  };
}
