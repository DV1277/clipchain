/** Shown wherever a report may be about a child. We pass nothing on to anyone. */
export function ChildHelp() {
  return (
    <p className="s-callout rep__child">
      <b>If a child is in danger now, call your local police.</b> You can also report to the NCMEC CyberTipline at{' '}
      <a href="https://report.cybertip.org" target="_blank" rel="noopener noreferrer">
        report.cybertip.org<span className="r-vh"> (opens in a new tab)</span>
      </a>
      . Sending a report here does not report it to either of them, so please contact them yourself.
    </p>
  )
}
