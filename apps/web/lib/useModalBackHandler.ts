'use client';

import { useEffect, useRef } from 'react';

/**
 * Intercepts the browser/mobile hardware Back button while a modal is open
 * so pressing Back closes the modal instead of navigating away from the page.
 * onClose may return false to keep the modal open, for example to ask before typed text is lost.
 */
export function useModalBackHandler(isOpen: boolean, onClose: () => unknown) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    let closedByPopstate = false;
    window.history.pushState({ fiveGChickenModal: true }, '');

    const handlePopState = () => {
      if (onCloseRef.current() === false) {
        window.history.pushState({ fiveGChickenModal: true }, '');
        return;
      }
      closedByPopstate = true;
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
