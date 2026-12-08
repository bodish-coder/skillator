export type DocumentationArtifact = { label: string; path: string }

const link = /(?<!!)\[([^\]\r\n]+)\]\((?:<([^>\r\n]+)>|([^()\s]+))\)/g

function artifactPath(target: string): string | null {
  let path: string
  try { path = decodeURIComponent(target.split('#', 1)[0] ?? '').replace(/^\.\//, '') } catch { return null }
  if (path.startsWith('/') || /[\\:\x00-\x1f\x7f]/.test(path) || path.split('/').includes('..')) return null
  return /\.(?:md|markdown|html?|pdf|svg|png|jpe?g|webp)$/i.test(path) ? path : null
}

/** Read Markdown links to document files from a ticket row. */
export function documentationArtifacts(line: string): DocumentationArtifact[] {
  const artifacts = new Map<string, DocumentationArtifact>()
  for (const match of line.matchAll(link)) {
    const path = artifactPath(match[2] ?? match[3] ?? '')
    if (!path || artifacts.has(path)) continue
    artifacts.set(path, { label: match[1]!.trim() || path, path })
  }
  return [...artifacts.values()]
}

export function documentationText(line: string): string {
  return line.replace(link, (match, _label, angle, bare) => artifactPath(angle ?? bare ?? '') ? '' : match)
    .replace(/ {2,}/g, ' ').trim()
}
