# Child safety: what an admin does

> Confirmed with the lawyer on 24 December 2026: these steps, the one-year preservation and what it covers, and what the record keeps about the account.

This page is for an admin who sees material that looks like the sexual abuse of a child. It may arrive as a report, or you may come across it in the held, sharing or report queues.

## Before anything else

- **Look no more than you need.** Once you can tell what it is, stop. Do not replay it. Do not open it "to be sure".
- **Do not download it, copy it, forward it or screenshot it.** Not to a colleague, not to yourself, not into a chat, an email, an issue or a support ticket.
- **Do not describe it in detail** in a note, an email or an issue.
- **Do not contact the person** who uploaded it, and do not tell them about the report.
- **Do not refuse, reject or take down first.** Those do not keep the files. Follow the steps below.

If a child is in immediate danger, call emergency services first (911 in the US).

## Steps

1. **Make sure there is a child-safety report.** If the clip reached you without one (in the held or sharing queue), send one yourself at `/report`, with the clip's ID and "A child may be at risk". That report hides the clip and its result page at once, even if a person kept the clip before, and holds its files.
2. **Report it to NCMEC.** Use the CyberTipline: [report.cybertip.org](https://report.cybertip.org). Federal law (18 U.S.C. 2258A) requires a provider to report as soon as reasonably possible once it has actual knowledge. Give the facts you have: the clip ID, the ticket number, when it was uploaded and reported. Do not attach a copy you made. Clipchain sends nothing to NCMEC by itself.
3. **Write down the CyberTipline report number** that NCMEC gives you.
4. **In the admin screen,** open the report, choose **Reported to NCMEC**, and enter that number. This removes the clip for good, hides its result page from others, blocks its bounty, and moves its files to a separate store for keeping.

If it is not abuse material but a child may still be at risk, use **Take down**, **Keep** or **Close** as usual. None of these three keeps the files beyond the normal time.

## What is kept, and for how long

While a child-safety report is open:

- The owner cannot delete the clip or their account. They are told only that it can't be deleted right now.
- The clip's files and record are not deleted when their usual time runs out.
- A copy of the files is put under `preserved/` in the private store.

After **Reported to NCMEC**, for **1 year** (`PRESERVATION_YEARS` in `shared/watch.ts`):

- The clip's files, moved under `preserved/`: the video, the still picture and any shared copy that existed.
- A record taken at that moment: the clip's row, its sharing request and, if it had one, the account's handle, email, name (as Google or Apple gave it), wallet addresses and the date it was made.
- The report itself, with the reporter's details and the CyberTipline number.

The owner can still delete the clip or the account. What is listed above stays, apart from the account.

18 U.S.C. 2258A(h), as amended by the REPORT Act of 2024, sets one year, confirmed with the lawyer. If something has to be kept longer, for example after a request from law enforcement, the software has no way to extend the year: ask the owner before it ends.

After the year, the files and the record are deleted by the retention job. The report's contact details and words are deleted one year after it was closed, or when the year of keeping ends if that is later. The ticket, the dates, the category, the outcome and the audit log stay.

## Who can see it

- **The preserved files and record** cannot be opened from the website, not even by an admin. Only someone with direct access to the storage and the database can reach them: the owner of Clipchain.
- **While the report is open,** an admin can open the video from the report. The screen does not load it by itself. Opening it is written to the audit log with your name, and so is every view of the report list.
- **Direct access to the storage or the database is not logged by Clipchain.** Turn on the provider's own access logs if you can, and write down who has these keys.

## Law enforcement requests

Do not answer them yourself and do not hand anything over. Pass every request from police, a court or any agency to the owner of Clipchain, who deals with it with the lawyer. Do not tell the person it concerns.

## Confirmed with the lawyer (24 December 2026)

- These steps.
- Keeping the files and the record for one year from the report to NCMEC, apart from the account.
- What the record keeps about the account: handle, email, name and wallet addresses.
- Deleting a report's contact details and free text one year after it closes, while the audit log, with admins' notes and CyberTipline numbers, stays.

## Still open

- Whether Clipchain needs to register with NCMEC as a provider before its first report. Ask the owner before sending one.
- Scanning: nothing in Clipchain looks for this material. See [SECURITY.md](SECURITY.md).
