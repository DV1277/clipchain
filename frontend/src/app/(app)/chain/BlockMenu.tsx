'use client'
// Rename and Delete for one block. Base UI's menu arrives after the page does,
// so it is not in the first load.
import { Menu } from '@base-ui/react/menu'
import { DotsThree } from '@phosphor-icons/react'

export default function BlockMenu({ title, onRename, onDelete }: { title: string; onRename: () => void; onDelete: () => void }) {
  return (
    <Menu.Root>
      <Menu.Trigger className="cb__more" aria-label={`Rename or delete ${title}`}>
        <DotsThree size={24} weight="bold" aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="menu__at" sideOffset={6} align="end">
          <Menu.Popup className="menu r-root">
            <Menu.Item className="menu__item" onClick={onRename}>
              Rename
            </Menu.Item>
            <Menu.Item className="menu__item menu__item--bad" onClick={onDelete}>
              Delete
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
