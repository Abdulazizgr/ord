'use client';

import { useEffect, useRef } from 'react';

/**
 * Automatically scrolls the active element (marked with `data-active="true"`)
 * into the horizontal center of its scrollable container so adjacent tabs stay visible.
 */
export function useCenterActiveTab<T extends HTMLElement = HTMLDivElement>(activeKey: unknown) {
  const containerRef = useRef<T | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const activeEl = container.querySelector<HTMLElement>('[data-active="true"]');
    if (!activeEl) return;

    if (container.scrollWidth <= container.clientWidth) return;

    const containerRect = container.getBoundingClientRect();
    const activeRect = activeEl.getBoundingClientRect();
    const offsetInside = activeRect.left - containerRect.left;
    const targetScrollLeft =
      container.scrollLeft + offsetInside - container.clientWidth / 2 + activeEl.clientWidth / 2;

    container.scrollTo({
      left: Math.max(0, targetScrollLeft),
      behavior: 'smooth',
    });
  }, [activeKey]);

  return containerRef;
}
