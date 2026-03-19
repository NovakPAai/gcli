import type { GqlCommandSpec } from '../graphql/introspect'
import { unwrapNamedType } from '../graphql/type-unwrapper'
import { rankBM25, tokenize, type BM25Doc } from './bm25'

function collectCommandText(command: GqlCommandSpec): string {
  const parts: string[] = [command.name]
  if (command.description) parts.push(command.description)

  for (const arg of command.args) {
    parts.push(arg.name)
    if (arg.description) parts.push(arg.description)
    const named = unwrapNamedType(arg.typeRef)
    if (named.kind) parts.push(named.kind)
    if (named.name) parts.push(named.name)
  }

  return parts.join(' ')
}

export function searchCommands(params: {
  commands: GqlCommandSpec[]
  queryText: string
  top?: number
}): GqlCommandSpec[] {
  const { commands, queryText, top = 10 } = params
  if (!queryText.trim()) return commands

  const docs: BM25Doc[] = commands.map((c, idx) => ({
    id: String(idx),
    tokens: tokenize(collectCommandText(c)),
  }))

  const ranked = rankBM25({ docs, queryText })
  const rankedIds = ranked.filter((r) => r.score > 0).map((r) => Number(r.id))
  const ordered = rankedIds.map((i) => commands[i]).filter(Boolean)
  const safeTop = Number.isFinite(top) ? Math.max(1, Math.floor(top)) : 10
  return ordered.slice(0, safeTop)
}
