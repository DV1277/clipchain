'use client'
// What /score shows before its script has run: the picker, so the page is
// never blank. The real flow takes over as soon as it loads.
import { Picker } from './Picker'

const wait = () => {}

export function ScoreShell() {
  return <Picker onFile={wait} reading={false} maxSeconds={60} error={null} />
}
