import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { swipeShouldClose } from './swipeClose';

type Handlers = {
  onPointerDown: (e: ReactPointerEvent) => void;
  onPointerUp: (e: ReactPointerEvent) => void;
  onPointerCancel: () => void;
};

/** Touch/pen swipe-to-close. Mouse is ignored so desktop click targets stay stable. */
export function useSwipeClose(onClose: () => void): Handlers {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  return {
    onPointerDown: (e) => {
      if (e.pointerType === 'mouse') return;
      start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    },
    onPointerUp: (e) => {
      const origin = start.current;
      start.current = null;
      if (!origin || origin.id !== e.pointerId) return;
      if (swipeShouldClose(e.clientX - origin.x, e.clientY - origin.y)) onClose();
    },
    onPointerCancel: () => {
      start.current = null;
    },
  };
}
