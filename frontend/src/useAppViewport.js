import { useEffect } from 'react';

// Mobile keyboards can resize only the visual viewport, leaving 100dvh unchanged.
export default function useAppViewport() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    const style = document.documentElement.style;
    let frame;

    const update = () => {
      // Keep browser zoom independent of the app layout.
      if (viewport.scale !== 1) return;
      style.setProperty('--app-viewport-height', `${viewport.height}px`);
      style.setProperty('--app-viewport-top', `${viewport.offsetTop}px`);
    };
    const scheduleUpdate = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };

    update();
    viewport.addEventListener('resize', scheduleUpdate);
    viewport.addEventListener('scroll', scheduleUpdate);
    window.addEventListener('resize', scheduleUpdate);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', scheduleUpdate);
      viewport.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      style.removeProperty('--app-viewport-height');
      style.removeProperty('--app-viewport-top');
    };
  }, []);
}
