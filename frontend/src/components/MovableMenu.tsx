import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react'
import { MinusIcon, PlusIcon } from './icons'

type Position = { x: number; y: number }
type Size = { width: number; height: number }
type Geometry = { position: Position | null; size: Size | null }

const MINIMIZED_KEY = 'metropulse.menuMinimized'
const COMPACT_WIDTH = 640
const DEFAULT_GEOMETRY: Geometry = { position: null, size: null }
const ARROWS: Record<string, Position> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
}

function minimumMenuHeight(menu: HTMLDivElement, rect: DOMRect, panel: HTMLDivElement | null) {
  if (!panel?.getClientRects().length) return rect.height

  // Reserve space for the controls and a scrollable panel, independently of its content.
  const style = getComputedStyle(menu)
  const bottomSpace = Math.max(parseFloat(style.paddingBottom), parseFloat(style.getPropertyValue('--app-menu-panel-bottom')))
  return panel.getBoundingClientRect().top - rect.top + bottomSpace
    + parseFloat(style.borderBottomWidth) + Math.min(112, window.innerHeight / 5)
}

export function MovableMenu({ overlay, expandedPanel, children, panel, panelKey }: {
  overlay: boolean; expandedPanel: boolean; children: ReactNode; panel?: ReactNode; panelKey?: string
}) {
  const menuRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null)
  const resizeRef = useRef<{ pointerId: number; x: number; y: number; rect: DOMRect } | null>(null)
  const [compactGeometry, setCompactGeometry] = useState(DEFAULT_GEOMETRY)
  const [panelGeometry, setPanelGeometry] = useState(DEFAULT_GEOMETRY)
  const [dragging, setDragging] = useState(false)
  // remembered across visits so the map stays clear for people who prefer it
  const [minimized, setMinimized] = useState(() => localStorage.getItem(MINIMIZED_KEY) === '1')

  if (!expandedPanel && panelGeometry !== DEFAULT_GEOMETRY) setPanelGeometry(DEFAULT_GEOMETRY)

  const { position, size } = expandedPanel ? panelGeometry : compactGeometry
  const setGeometry = expandedPanel ? setPanelGeometry : setCompactGeometry

  const toggleMinimized = () => {
    setMinimized((current) => {
      localStorage.setItem(MINIMIZED_KEY, current ? '0' : '1')
      return !current
    })
  }

  const isMinimized = overlay && minimized
  const requestedWidth = size?.width ?? COMPACT_WIDTH

  const constrain = useCallback((point: Position): Position => {
    const menu = menuRef.current
    if (!menu) return point
    const rect = menu.getBoundingClientRect()
    const requiredHeight = minimumMenuHeight(menu, rect, panelRef.current)
    const requiredWidth = isMinimized ? rect.width : Math.min(requestedWidth, window.innerWidth - 16)
    return {
      x: Math.max(8, Math.min(point.x, window.innerWidth - requiredWidth - 8)),
      y: Math.max(8, Math.min(point.y, window.innerHeight - requiredHeight - 8)),
    }
  }, [isMinimized, requestedWidth])

  // Keep the controls reachable when the viewport or menu chrome changes.
  useEffect(() => {
    if (!overlay || !menuRef.current) return
    const fit = () => setGeometry(current => {
      if (!current.position) return current
      const next = constrain(current.position)
      return next.x === current.position.x && next.y === current.position.y ? current : { ...current, position: next }
    })
    const observer = new ResizeObserver(fit)
    observer.observe(menuRef.current)
    window.addEventListener('resize', fit)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
    }
  }, [overlay, constrain, setGeometry])

  function moveMenu(position: Position | null) {
    setGeometry(current => ({ ...current, position }))
  }

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0) return
    const rect = menuRef.current!.getBoundingClientRect()
    dragRef.current = { pointerId: event.pointerId, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    moveMenu(constrain({ x: event.clientX - drag.offsetX, y: event.clientY - drag.offsetY }))
  }

  const stopDrag = () => {
    dragRef.current = null
    setDragging(false)
  }

  const moveWithKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Home') {
      event.preventDefault()
      moveMenu(null)
      return
    }
    const direction = ARROWS[event.key]
    if (!direction) return
    event.preventDefault()
    const rect = menuRef.current!.getBoundingClientRect()
    const step = event.shiftKey ? 48 : 16
    moveMenu(constrain({ x: rect.left + direction.x * step, y: rect.top + direction.y * step }))
  }

  function resizeMenu(rect: DOMRect, width: number, height: number) {
    const menu = menuRef.current!
    setGeometry({
      position: { x: rect.left, y: rect.top },
      size: {
        width: Math.min(window.innerWidth - rect.left - 8, Math.max(300, width)),
        height: Math.min(window.innerHeight - rect.top - 8, Math.max(minimumMenuHeight(menu, rect, panelRef.current), height)),
      },
    })
  }

  function startResize(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0) return
    const rect = menuRef.current!.getBoundingClientRect()
    resizeRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, rect }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveResize(event: PointerEvent<HTMLButtonElement>) {
    const resize = resizeRef.current
    if (!resize || resize.pointerId !== event.pointerId) return
    resizeMenu(resize.rect, resize.rect.width + event.clientX - resize.x, resize.rect.height + event.clientY - resize.y)
  }

  function stopResize() {
    resizeRef.current = null
  }

  function resizeWithKeyboard(event: KeyboardEvent<HTMLButtonElement>) {
    const direction = ARROWS[event.key]
    if (!direction) return
    event.preventDefault()
    const rect = menuRef.current!.getBoundingClientRect()
    const step = event.shiftKey ? 48 : 16
    resizeMenu(rect, rect.width + direction.x * step, rect.height + direction.y * step)
  }

  const menuStyle: CSSProperties & Partial<Record<'--app-menu-left' | '--app-menu-top' | '--app-menu-right-gap' | '--app-menu-width' | '--app-menu-height-limit' | '--app-menu-bottom-gap', string>> = {
    ...(position && {
      '--app-menu-left': `${position.x}px`,
      '--app-menu-top': `${position.y}px`,
      '--app-menu-right-gap': 'max(8px, env(safe-area-inset-right))',
    }),
    ...(size && !isMinimized && {
      '--app-menu-width': `${size.width}px`,
      height: size.height,
      '--app-menu-height-limit': '100dvh',
      '--app-menu-bottom-gap': '8px',
    }),
  }

  return (
    <div
      ref={menuRef}
      className={`app-menu${overlay ? ' app-menu-overlay' : ''}${expandedPanel ? ' app-menu-panel-open' : ''}${isMinimized ? ' app-menu-minimized' : ''}${dragging ? ' menu-dragging' : ''}`}
      style={overlay ? menuStyle : undefined}
    >
      {overlay && (
        <div className="menu-toolbar">
          <button
            type="button"
            className="menu-drag-handle"
            aria-label="Move menu"
            title="Drag to move. Use arrow keys when focused; Home resets the position."
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={stopDrag}
            onPointerCancel={stopDrag}
            onLostPointerCapture={stopDrag}
            onKeyDown={moveWithKeyboard}
          >
            <span aria-hidden="true">⠿</span> {isMinimized ? 'MetroPulse NYC 🚇' : 'Move menu'}
          </button>
          <button
            type="button"
            className="menu-minimize-btn"
            aria-expanded={!isMinimized}
            aria-label={isMinimized ? 'Expand menu' : 'Minimize menu'}
            title={isMinimized ? 'Expand menu' : 'Minimize menu'}
            onClick={toggleMinimized}
          >
            {isMinimized ? <PlusIcon size={15} /> : <MinusIcon size={15} />}
          </button>
        </div>
      )}
      <div className="menu-content" hidden={isMinimized}>
        {children}
        {panel !== undefined && <div className="menu-panel" key={panelKey} ref={panelRef}>{panel}</div>}
      </div>
      {overlay && !isMinimized && (
        <button type="button" className="menu-resize-handle" aria-label="Resize menu"
          title="Drag to resize or use the arrow keys when focused."
          onPointerDown={startResize} onPointerMove={moveResize} onPointerUp={stopResize}
          onPointerCancel={stopResize} onLostPointerCapture={stopResize} onKeyDown={resizeWithKeyboard} />
      )}
    </div>
  )
}
