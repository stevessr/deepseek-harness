/**
 * Local-storage-backed panel width with a pointer-capture resize handle.
 * The settings panel keeps a single-column content area whose natural width
 * (800px) is too narrow for dense editors; a right-edge grip lets the user
 * widen it and persists the choice across refreshes. No third-party drag
 * library: pointer capture (the same pattern `TrajectoryTimeline` uses) drives
 * the live width, and a keyboard path (ArrowLeft/Right) keeps the handle
 * reachable without a pointer.
 * @module @deepseek-ai/dsh-ui-settings-general/use-resizable-width
 */

import { useCallback, useEffect, useState } from 'react'

/** localStorage key for the persisted panel width (pixels). */
const STORAGE_KEY = 'dsh.settings.panelWidth'

/** Default width when nothing is persisted or storage is unavailable. */
const DEFAULT_WIDTH = 800

/** Floor below which the content column (nav rail + editors) becomes unusable. */
const MIN_WIDTH = 480

/** Ceiling keeping the panel off the viewport edges on very wide screens. */
const MAX_WIDTH = 1400

/** Step (px) the keyboard path moves the width per Arrow press. */
const KEYBOARD_STEP = 16

/**
 * Read the persisted width once; a missing key, a non-finite number, or an
 * unavailable localStorage (non-browser, private mode) all resolve to the
 * default. The value is clamped to the live viewport so a width persisted on a
 * wide monitor does not overflow a narrower one on reload.
 */
function readWidth(): number {
  if (typeof localStorage === 'undefined') return DEFAULT_WIDTH
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === null) return DEFAULT_WIDTH
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) return DEFAULT_WIDTH
    return clamp(parsed)
  } catch {
    return DEFAULT_WIDTH
  }
}

/** Clamp a candidate width to the [MIN_WIDTH, viewport-aware MAX_WIDTH] range. */
function clamp(width: number): number {
  const ceiling = typeof window === 'undefined'
    ? MAX_WIDTH
    : Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - 48))
  return Math.min(ceiling, Math.max(MIN_WIDTH, width))
}

/** Persist the width, swallowing storage failures (quota, private mode). */
function writeWidth(width: number): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, String(width))
  } catch (error) {
    console.error('settings panel: width persistence failed:', error)
  }
}

/**
 * Own the panel width: initial from storage, live updates from a pointer drag
 * or keyboard arrows, and persistence on settle.
 * @returns the current width and the pointer/keyboard handlers for the grip.
 */
export function useResizableWidth(): {
  width: number
  /** Spread onto the grip element: pointer capture + keyboard arrows. */
  gripProps: {
    onPointerDown: (event: React.PointerEvent) => void
    onKeyDown: (event: React.KeyboardEvent) => void
  }
} {
  const [width, setWidth] = useState(readWidth)
  const [drag, setDrag] = useState<{ startX: number; startWidth: number } | undefined>(undefined)

  const onPointerDown = useCallback((event: React.PointerEvent) => {
    event.preventDefault()
    // setPointerCapture is a DOM method some test runtimes (jsdom) omit; guard
    // it so the drag still arms without capture, dispatching move/up to document.
    if (typeof event.currentTarget.setPointerCapture === 'function') {
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    setDrag({ startX: event.clientX, startWidth: width })
  }, [width])

  useEffect(() => {
    if (drag === undefined) return
    const onMove = (event: PointerEvent): void => {
      const delta = event.clientX - drag.startX
      setWidth(clamp(drag.startWidth + delta))
    }
    const onUp = (event: PointerEvent): void => {
      // A captured-pointer pointerup fires on the capture target; the move
      // handler already advanced width to match, so persist the final value.
      const delta = event.clientX - drag.startX
      const final = clamp(drag.startWidth + delta)
      setWidth(final)
      writeWidth(final)
      setDrag(undefined)
    }
    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerup', onUp)
    return () => {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
    }
  }, [drag])

  // Persist on keyboard edits; the pointer path writes on pointerup above.
  useEffect(() => {
    if (drag === undefined) writeWidth(width)
  }, [drag, width])

  const onKeyDown = useCallback((event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const step = event.key === 'ArrowLeft' ? -KEYBOARD_STEP : KEYBOARD_STEP
    setWidth((current) => {
      const next = clamp(current + step)
      writeWidth(next)
      return next
    })
  }, [])

  return { width, gripProps: { onPointerDown, onKeyDown } }
}
