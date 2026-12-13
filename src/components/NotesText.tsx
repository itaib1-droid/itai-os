// Renders an application's free-text notes. Notes imported from the job
// tracker are mostly Hebrew and often carry long URLs (a tailored CV in Google
// Docs, for example); printed raw, those overflowed the card and ran over the
// cards beside it. Each URL is shown here as a short link instead, and the
// text direction follows the note's own first strong character, so Hebrew
// notes read right to left while English ones stay left to right.

const URL_RE = /(https?:\/\/[^\s)]+)/g;

function labelFor(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname === "docs.google.com") {
      if (u.pathname.startsWith("/document/")) return "Google Doc";
      if (u.pathname.startsWith("/spreadsheets/")) return "Google Sheet";
      if (u.pathname.startsWith("/presentation/")) return "Google Slides";
    }
    if (u.hostname === "drive.google.com") return "Google Drive";
    return u.hostname.replace(/^www\./, "");
  } catch {
    return "link";
  }
}

export default function NotesText({ text }: { text: string }) {
  // split() with a capturing group keeps the URLs at the odd indexes.
  const parts = text.split(URL_RE);
  return (
    <div className="companyNotes" dir="auto">
      {parts.map((part, i) => {
        if (i % 2 === 0) return part;
        // A sentence's closing period sticks to the URL before it; keep it as
        // text so the link itself still opens.
        const trailing = part.match(/[.,;:]+$/)?.[0] ?? "";
        const href = trailing ? part.slice(0, -trailing.length) : part;
        return (
          <span key={i}>
            <a href={href} target="_blank" rel="noopener noreferrer" className="noteLink" dir="ltr">
              {labelFor(href)} ↗
            </a>
            {trailing}
          </span>
        );
      })}
    </div>
  );
}
