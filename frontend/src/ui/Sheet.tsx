'use client'
import { ReactNode } from 'react'
import { Drawer } from '@base-ui/react/drawer'

/** A sheet from the bottom on phones, a centred panel on wider screens. Swipe down or press Escape to close. */
export function Sheet({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; children: ReactNode }) {
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Backdrop className="r-sheet__backdrop" />
        <Drawer.Viewport className="r-sheet__viewport">
          <Drawer.Popup className="r-sheet__popup r-root">
            <div className="r-sheet__grab" aria-hidden />
            <Drawer.Content>
              <Drawer.Title className="r-big" style={{ fontSize: 26, marginBottom: 10 }}>
                {title}
              </Drawer.Title>
              {description && <Drawer.Description style={{ color: 'var(--color-ash)', marginBottom: 18 }}>{description}</Drawer.Description>}
              {children}
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  )
}
