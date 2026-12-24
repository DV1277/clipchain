// The contract for the new scoring flow: uploads in pieces, trim points, and
// the extra fields the /score screens read. The backend implements it
// (backend/src/routes/uploads.ts, routes/clips.ts, clips/view.ts) and the
// website reads it (frontend/src/score/). Change it in one place, here.
import type { Claim, Clip } from './api.ts'

export type VideoType = 'video/mp4' | 'video/quicktime' | 'video/webm'

/** POST /api/uploads */
export interface UploadStartRequest {
  contentType: VideoType
  /** Bytes the browser will send: the trimmed file if it trimmed, else the original. */
  size: number
  /** What the browser measured. A hint only; the server measures again. */
  durationSeconds?: number | null
}

export interface UploadPartLink {
  /** Starts at 1. */
  partNumber: number
  /** PUT exactly this part's bytes here, with no extra headers. */
  url: string
  expiresAt: string
}

/** 201 from POST /api/uploads. */
export interface UploadSession {
  clipId: string
  /** Every part is this many bytes except the last. 8 MiB unless the file is smaller. */
  partSize: number
  partCount: number
  /** Links for some or all parts. Ask for the rest, or for fresh ones, with /parts. */
  parts: UploadPartLink[]
}

/** GET /api/uploads/:id. What the server already holds, so a reopened page can resume. */
export interface UploadProgress {
  clipId: string
  size: number
  partSize: number
  partCount: number
  uploadedParts: number[]
  complete: boolean
}

/** POST /api/uploads/:id/parts. 200 is UploadPartsResponse. */
export interface UploadPartsRequest {
  partNumbers: number[]
}
export interface UploadPartsResponse {
  parts: UploadPartLink[]
}

/** 200 from POST /api/uploads/:id/complete. No body is needed: the server lists the parts itself. */
export interface UploadComplete {
  clipId: string
  size: number
}

/** POST /api/clips/:id/score. 202 is a FlowClip. */
export interface ScoreRequest {
  /** The tick box: "I filmed this and I'm 18+. AI services (Google, TwelveLabs) watch it." */
  confirmed: true
  /** Seconds into the uploaded file. Absent or null means the start. */
  trimStart?: number | null
  /** Seconds into the uploaded file. Absent or null means the end. The kept part must fit maxClipSeconds. */
  trimEnd?: number | null
  /**
   * sourceKey() of the video the person picked, before any trimming in the
   * browser. Two clips cut from one video share it, and only the first is
   * scored: the second ends as a duplicate.
   */
  sourceKey?: string | null
}

/**
 * Names a video file without reading all of it, so a phone can work it out
 * for a large video in a moment. Lowercase hex SHA-256 of the UTF-8 text
 * `clipchain-source-v1:<size in bytes>:` followed by the file's bytes: the
 * whole file when it is 12 MiB or smaller; otherwise its first 4 MiB, the
 * 4 MiB starting at floor(size / 2) - 2 MiB, and its last 4 MiB, in that order.
 * The browser and the server must compute it the same way.
 */
export const SOURCE_KEY = {
  prefix: 'clipchain-source-v1:',
  windowBytes: 4 * 1024 * 1024,
  wholeFileUpTo: 12 * 1024 * 1024,
} as const

/**
 * The line under the clip while the machine chews. Worked out by the server
 * from the real stages: storage, trimming and the still frame are
 * reading_frames; fingerprint is hunting_copies; the two models and the
 * score are weighing_odds. Uploading is shown by the browser itself.
 */
export type ChewStage = 'reading_frames' | 'hunting_copies' | 'weighing_odds'

/** GET /api/clips/:id and the 202 from /score. */
export interface FlowClip extends Omit<Clip, 'claim'> {
  /** Where the title came from: the model's event name, or the owner renaming it. */
  titleSource: 'model' | 'owner' | null
  /** True when the signed-in (or temporary) account owns this clip. */
  isOwner: boolean
  /** null unless status is 'processing'. */
  chewStage: ChewStage | null
  /** The part that was scored, in seconds of the uploaded file. */
  trim: { start: number; end: number } | null
  /** A link to the still frame that lasts a few minutes. Owner only; null for everyone else. */
  stillUrl: string | null
  /** Owner only, and only when true: this page is hidden from everyone else
   *  because of a report, so anyone else asking for it gets 404. */
  hiddenFromOthers?: boolean
  /** Shared views hide the wallet and keep only the transaction link. */
  claim: (Omit<Claim, 'walletAddress'> & { walletAddress: string | null }) | null
}
