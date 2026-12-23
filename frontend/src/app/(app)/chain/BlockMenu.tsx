'use client'
// Share, Rename and Delete for one block. Base UI's menu arrives after the page does,
// so it is not in the first load.
import { Menu } from '@base-ui/react/menu'
import { DotsThree } from '@phosphor-icons/react'

interface Props {
  title: string
  onShare: () => void
  onRename: () => void
  onDelete: () => void
}

export default function BlockMenu({ title, onShare, onRename, onDelete }: Props) {
  return (
    <Menu.Root>
      <Menu.Trigger className="cb__more" aria-label={`Share, rename or delete ${title}`}>
        <DotsThree size={24} weight="bold" aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="menu__at" sideOffset={6} align="end">
          <Menu.Popup className="menu r-root">
            <Menu.Item className="menu__item" onClick={onShare}>
              Share
            </Menu.Item>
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
