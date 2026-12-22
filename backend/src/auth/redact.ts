// Keeps wallet addresses, emails, codes and links out of the logs.
const redact = (text: unknown) => String(text)
  .replace(/https?:\/\/[^\s"')]+/g, '[link]')
  .replace(/[^\s@"'<>()=,]+@[^\s@"'<>()=,]+/g, '[email]')
  .replace(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g, '[address]')
  .replace(/\b\d{6}\b/g, '[code]');

export { redact };
