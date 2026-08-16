import type { CandidateRequest, InputTriggerCandidate } from '@deepseek-ai/dsh-client-ui-input-trigger/client'

const MAX_CACHE_ENTRIES = 64

/** One successful backend answer retained for local non-whitespace refinement. */
export interface CompletionCacheEntry {
  readonly query: string
  readonly candidates: readonly InputTriggerCandidate[]
}

/**
 * Whether `next` only appends non-whitespace characters to `previous`.
 * @param previous - Earlier successful completion query.
 * @param next - Current completion query.
 * @returns Whether local cache refinement is valid.
 */
export function isNonWhitespaceExtension(previous: string, next: string): boolean {
  if (!next.startsWith(previous)) return false
  const suffix = next.slice(previous.length)
  return suffix.length === 0 || !/\s/u.test(suffix)
}

/**
 * Score a candidate token for prefix and ordered-subsequence matches.
 * @param name - Candidate token to score.
 * @param token - Incomplete token typed by the user.
 * @returns A ranking score, or `undefined` when the token does not match.
 */
export function candidateScore(name: string, token: string): number | undefined {
  if (token === '') return 0
  const lowerName = name.toLowerCase()
  const lowerToken = token.toLowerCase()
  if (lowerName.startsWith(lowerToken)) return 10_000 - name.length
  let cursor = 0
  let score = 0
  for (const char of lowerToken) {
    const at = lowerName.indexOf(char, cursor)
    if (at < 0) return undefined
    score += at === cursor ? 8 : 1
    cursor = at + 1
  }
  return score - name.length
}

/** Add the complete shell line used when the trigger span is replaced. */
function withInsertionHint(candidate: InputTriggerCandidate, query: string): InputTriggerCandidate {
  const token = query.match(/(?:^|\s)(\S*)$/u)?.[1] ?? ''
  return { ...candidate, hint: `${query.slice(0, query.length - token.length)}${candidate.name}` }
}

/**
 * Rank cached rows against the current incomplete shell token.
 * @param candidates - Previously fetched candidate rows.
 * @param query - Current complete shell query.
 * @returns Ranked rows with complete insertion hints.
 */
export function filterCachedCandidates(
  candidates: readonly InputTriggerCandidate[],
  query: string,
): readonly InputTriggerCandidate[] {
  const token = query.match(/(?:^|\s)(\S*)$/u)?.[1] ?? ''
  return candidates
    .map((candidate, index) => ({
      candidate,
      index,
      score: candidateScore(candidate.name, token),
      prefix: candidate.name.toLowerCase().startsWith(token.toLowerCase()),
    }))
    .filter((item): item is typeof item & { score: number } => item.score !== undefined)
    .sort((left, right) => Number(right.prefix) - Number(left.prefix) || right.score - left.score || left.index - right.index)
    .map(item => withInsertionHint(item.candidate, query))
}

/**
 * Fetch once, then locally refine an eligible non-whitespace query extension.
 * @param cache - Cache-keyed successful completion answers.
 * @param cacheKey - Session/profile/workspace identity owning the composer query.
 * @param req - Current completion request.
 * @param fetcher - Host completion request function.
 * @returns Candidates for the current query.
 */
export async function completeWithCache(
  cache: Map<string, CompletionCacheEntry>,
  cacheKey: string,
  req: CandidateRequest,
  fetcher: (request: CandidateRequest) => Promise<readonly InputTriggerCandidate[]>,
): Promise<readonly InputTriggerCandidate[]> {
  const previous = cache.get(cacheKey)
  if (previous !== undefined && isNonWhitespaceExtension(previous.query, req.query)) {
    cache.delete(cacheKey)
    cache.set(cacheKey, previous)
    return filterCachedCandidates(previous.candidates, req.query)
  }
  const candidates = (await fetcher(req)).map(candidate => withInsertionHint(candidate, req.query))
  cache.delete(cacheKey)
  cache.set(cacheKey, { query: req.query, candidates })
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
  return candidates
}
