// Names of stored files that follow from a clip's id.

// A still frame is named after its clip, so it can be found even if the worker
// stopped before recording it.
const stillKeyFor = (clipId: string) => `stills/${clipId}.jpg`;

export { stillKeyFor };
