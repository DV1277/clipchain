// Where a share stands, in the website's words.
import type { ShareStatus } from '@shared/watch.ts'
import { wordsFor } from '@/session/words'
import { ApiError } from '@/score/api'

export type ShareTone = 'wait' | 'live' | 'no'

export function shareWords(share: ShareStatus): { short: string; long: string; tone: ShareTone } {
  if (share.underReview && share.state !== 'taken_down' && share.state !== 'refused') {
    return { short: 'Hidden while checked', long: 'Hidden from Watch while a report is checked.', tone: 'no' }
  }
  switch (share.state) {
    case 'asked':
      return share.approved
        ? { short: 'Going into Watch', long: 'Approved. The copy for Watch is being made.', tone: 'wait' }
        : { short: 'Waiting for a check', long: 'Waiting for a person to check it.', tone: 'wait' }
    case 'live':
      return { short: 'Live in Watch', long: 'Live in Watch. Anyone can see it.', tone: 'live' }
    case 'refused':
      return share.timedOut
        ? { short: 'Request closed', long: 'The request is closed. It isn’t in Watch.', tone: 'no' }
        : { short: 'Not accepted', long: 'Not accepted for Watch.', tone: 'no' }
    case 'taken_down':
      return { short: 'Taken down', long: 'Taken down. It isn’t in Watch.', tone: 'no' }
  }
}

const WORDS: Record<string, string> = {
  confirm_required: 'Tick all three boxes first.',
  invalid_request: 'Check the title and the place, then try again.',
  not_shareable: 'This clip can’t go in Watch.',
  video_gone: 'The video has been deleted, so it can’t go in Watch. You can still send the result.',
  already_shared: 'This one has already been asked for.',
  under_review: 'A report about this clip is being checked, so it can’t be shared yet.',
  daily_limit_reached: 'That’s five requests today. Try again tomorrow.',
  sharing_closed: 'Sharing to Watch is closed right now.',
  not_found: 'This clip isn’t there any more.',
}

export const shareError = (err: unknown) => (err instanceof ApiError && WORDS[err.code]) || wordsFor(err)
