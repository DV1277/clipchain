'use client'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getVideo } from './api'
import { wordsFor } from './words'

/**
 * The private video, behind a link that lasts a few minutes. Asking for the
 * link is what the server logs as a view, so for urgent reports nothing is
 * asked for, or shown, until the button is pressed.
 */
export function AdminVideo({ clipId, ask }: { clipId: string; ask: boolean }) {
  const [shown, setShown] = useState(!ask)
  const [broken, setBroken] = useState(false)
  const video = useQuery({
    queryKey: ['admin', 'video', clipId],
    queryFn: () => getVideo(clipId),
    enabled: shown,
    // One link per visit: not refreshed behind the person's back, not kept after.
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  if (!shown) {
    return (
      <div className="adm-screen">
        <p>Not loaded. Showing it is logged with your name.</p>
        <button type="button" className="adm-btn" onClick={() => setShown(true)}>
          Show the video
        </button>
      </div>
    )
  }
  const again = () => {
    setBroken(false)
    void video.refetch()
  }
  if (video.isError || broken) {
    return (
      <div className="adm-screen">
        <p role="alert">{video.isError ? wordsFor(video.error) : 'The video stopped loading. Its link may have expired.'}</p>
        <button type="button" className="adm-btn" onClick={again}>
          Get a new link
        </button>
      </div>
    )
  }
  if (!video.data) {
    return (
      <div className="adm-screen">
        <p role="status">Getting the link…</p>
      </div>
    )
  }
  return (
    <>
      <video key={video.data.url} className="adm-video" src={video.data.url} controls playsInline preload="metadata" aria-label="The clip" onError={() => setBroken(true)} />
      <p className="adm-note">
        {video.data.source === 'original' ? 'Original file.' : 'Shared copy (the original is deleted).'} Private link, lasts {Math.round(video.data.expiresInSeconds / 60)} minutes. This view is logged.
      </p>
    </>
  )
}
