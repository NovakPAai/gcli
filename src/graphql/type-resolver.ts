import type { GqlTypeRef } from './introspect'
import { introspectType } from './introspect'
import { unwrapNamedType } from './type-unwrapper'

type Cache = {
  // key: `${endpoint}::${typeName}`
  get: (key: string) => any | undefined
  set: (key: string, value: any) => void
}

const SCALAR_LIKE_KINDS = new Set(['SCALAR', 'ENUM'])
const OBJECT_LIKE_KINDS = new Set(['OBJECT', 'INTERFACE'])

export function buildScalarSelectionFieldsForType(typeDef: {
  kind: string
  fields?: Array<{ name: string; args?: Array<{ name: string }>; type: GqlTypeRef }>
}): string[] {
  const fields = typeDef.fields ?? []
  const scalarFieldNames: string[] = []

  for (const f of fields) {
    // Selection set fields must not require arguments in MVP mode.
    if ((f.args ?? []).length > 0) continue
    const unwrapped = unwrapNamedType(f.type)
    if (SCALAR_LIKE_KINDS.has(unwrapped.kind)) {
      scalarFieldNames.push(f.name)
    }
  }

  return scalarFieldNames
}

export async function buildSelectionSetForReturnType(params: {
  endpoint: string
  token?: string
  returnTypeRef: GqlTypeRef
  cache?: Cache
  selectionDepth?: number
  selectionFieldLimit?: number
}): Promise<string | null> {
  const {
    endpoint,
    token,
    returnTypeRef,
    cache,
    selectionDepth = 1,
    selectionFieldLimit = 12,
  } = params

  const named = unwrapNamedType(returnTypeRef)
  const typeName = named.name
  if (!typeName) return null

  // Scalar/Enum return types: no selection set needed
  if (named.kind === 'SCALAR' || named.kind === 'ENUM') return null

  // Unions can't be queried without fragments (MVP fallback)
  if (named.kind === 'UNION') {
    return `{ __typename }`
  }

  async function getTypeDef(type: string): Promise<{
    kind: string
    fields?: Array<{ name: string; args?: Array<{ name: string }>; type: GqlTypeRef }>
  }> {
    const cacheKey = `${endpoint}::${type}`
    const cached = cache?.get(cacheKey)
    if (cached) return cached
    const loaded = await introspectType({ endpoint, token, typeName: type })
    cache?.set(cacheKey, loaded)
    return loaded
  }

  async function buildNestedFields(paramsNested: {
    typeName: string
    depthLeft: number
    seenPath: Set<string>
  }): Promise<string[]> {
    const { typeName: nestedTypeName, depthLeft, seenPath } = paramsNested
    if (depthLeft <= 0) return []

    const typeDef = await getTypeDef(nestedTypeName)
    const fields = typeDef.fields ?? []
    const scalarFields: string[] = []
    const objectFields: string[] = []

    for (const f of fields) {
      if ((f.args ?? []).length > 0) continue
      const unwrapped = unwrapNamedType(f.type)
      if (SCALAR_LIKE_KINDS.has(unwrapped.kind)) {
        scalarFields.push(f.name)
      } else if (unwrapped.name && OBJECT_LIKE_KINDS.has(unwrapped.kind)) {
        objectFields.push(f.name)
      }
    }

    const lines: string[] = ['__typename']
    for (const scalar of scalarFields.slice(0, selectionFieldLimit)) {
      lines.push(scalar)
    }

    if (depthLeft <= 1) return Array.from(new Set(lines))

    for (const f of fields) {
      if ((f.args ?? []).length > 0) continue
      const unwrapped = unwrapNamedType(f.type)
      if (!unwrapped.name || !OBJECT_LIKE_KINDS.has(unwrapped.kind)) continue
      if (!objectFields.includes(f.name)) continue
      if (lines.length >= selectionFieldLimit + 1) break
      if (seenPath.has(unwrapped.name)) continue

      const nextSeen = new Set(seenPath)
      nextSeen.add(unwrapped.name)
      const childLines = await buildNestedFields({
        typeName: unwrapped.name,
        depthLeft: depthLeft - 1,
        seenPath: nextSeen,
      })
      if (!childLines.length) continue
      lines.push(`${f.name} {\n${childLines.map((line) => `  ${line}`).join('\n')}\n}`)
    }

    return Array.from(new Set(lines))
  }

  if (OBJECT_LIKE_KINDS.has(named.kind)) {
    const lines = await buildNestedFields({
      typeName,
      depthLeft: Math.max(1, selectionDepth),
      seenPath: new Set([typeName]),
    })
    return `{\n${lines.map((f) => `  ${f}`).join('\n')}\n}`
  }

  // Fallback: at least __typename if possible
  return `{ __typename }`
}

