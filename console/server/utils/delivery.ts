// What a pull request says about itself: the cards it delivers, QA's proof per criterion, screenshots and a preview.
// The lanes write these blocks (skills/factory-board/references/writing-standard.md). Agents wrote the text: it is shown, never trusted.
export interface Criterion { text: string; done: boolean; proof?: string }
export interface Delivery { issues: number[]; criteria: Criterion[]; screenshots: string[]; previewUrl?: string }

const MAX_IMAGES = 12

const block = (body: string, name: string) => body.split(`<!-- factory:${name} -->`)[1]?.split(`<!-- /factory:${name} -->`)[0] ?? ''

/** The address the lanes use for an image committed in this repository, pinned to a commit. */
export function repoImage(url: string, repo: string): { path: string; ref: string } | null {
  const [, ownerRepo, ref, path] = url.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/raw\/([0-9a-f]{7,40})\/([\w./-]+\.(?:png|jpe?g|webp|gif))$/i) ?? []
  if (!path || ownerRepo!.toLowerCase() !== repo.toLowerCase() || path.split('/').includes('..')) return null
  return { path, ref: ref! }
}

function readCriteria(text: string): Criterion[] {
  const found: Criterion[] = []
  for (const line of text.split('\n')) {
    const item = line.match(/^\s*- \[([ xX])\] (.+?)\\?\s*$/)
    const proof = line.match(/^\s*↳\s*(.+?)\s*$/)
    if (item) found.push({ text: item[2]!, done: item[1] !== ' ' })
    else if (proof && found.length) found.at(-1)!.proof = proof[1]
  }
  return found
}

export function readDelivery(body: string, repo: string): Delivery {
  // A quoted line is what an agent or a commenter said, not what the pull request is for
  const own = body.split('\n').filter((l) => !l.trimStart().startsWith('>')).join('\n')
  const issues = [...own.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|refs?):?\s+#(\d+)\b/gi)].map((m) => Number(m[1]))
  const images = [...own.matchAll(/https:\/\/github\.com\/[^\s"')<>]+/g)].map((m) => m[0]).filter((url) => repoImage(url, repo))
  const preview = own.match(/^\s*(?:[-*]\s+)?(?:\*\*)?Preview:(?:\*\*)?\s*<?(https:\/\/[^\s<>]+)>?\s*$/im)?.[1]
  return {
    issues: [...new Set(issues)], criteria: readCriteria(block(own, 'ac')),
    screenshots: [...new Set(images)].slice(0, MAX_IMAGES), ...(preview && { previewUrl: preview }),
  }
}

/** QA has proved every criterion, or someone marked the pull request ready. */
export const isDelivered = (draft: boolean, criteria: Criterion[]) => !draft || (criteria.length > 0 && criteria.every((c) => c.done))
