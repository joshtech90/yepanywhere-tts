function isVisualizationPath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    (path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path)) &&
    !path.startsWith("//") &&
    !/\p{C}/u.test(path) &&
    /\.html?$/i.test(path)
  );
}

export function decodeVisualizationHref(href: string): string | undefined {
  if (/[?#]/.test(href)) return;
  try {
    const path = decodeURIComponent(href);
    if (isVisualizationPath(path)) return path;
  } catch {
    return;
  }
}
