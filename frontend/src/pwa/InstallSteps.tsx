// The iPhone way: Safari has no install button to call.
import { Export, PlusSquare } from '@phosphor-icons/react'

export function InstallSteps() {
  return (
    <>
      <ol className="steps">
        <li>
          <Export size={22} weight="bold" aria-hidden />
          <span>
            Tap <b>Share</b> in your browser.
          </span>
        </li>
        <li>
          <PlusSquare size={22} weight="bold" aria-hidden />
          <span>
            Tap <b>Add to Home Screen</b>.
          </span>
        </li>
      </ol>
      <p className="pwa__note">You’ll sign in once more after installing.</p>
    </>
  )
}
