interface SessionTitles {
  customTitle?: string | null;
  title?: string | null;
  initialPrompt?: string | null;
}

function withoutUploadFooter(title?: string | null): string {
  if (!title) return "";
  // Retained summaries may already have flattened the prompt's line breaks.
  const footer = title.search(
    /(?:^|\s)User uploaded files(?: in \.attachments)?:\s*-/,
  );
  return (footer < 0 ? title : title.slice(0, footer)).trim();
}

export function cockpitSessionTitle(session?: SessionTitles | null): string {
  return (
    session?.customTitle?.trim() ||
    withoutUploadFooter(session?.title) ||
    withoutUploadFooter(session?.initialPrompt)
  );
}
