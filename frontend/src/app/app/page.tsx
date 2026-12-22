import { redirect } from 'next/navigation'

/** The old flow lived here. It is /score now. */
export default function AppRedirect() {
  redirect('/score')
}
