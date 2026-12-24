'use client';

import { useEffect, useRef } from 'react';

/**
 * Intercepts the browser/mobile hardware Back button while a modal is open
 * so pressing Back closes the modal instead of navigating away from the page.
 */
export function useModalBackHandler(isOpen: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    let closedByPopstate = false;
    window.history.pushState({ fiveGChickenModal: true }, '');

    const handlePopState = () => {
      closedByPopstate = true;
      onCloseRef.current();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (!closedByPopstate && window.history.state?.fiveGChickenModal) {
        window.history.back();
      }
    };
  }, [isOpen]);
}
