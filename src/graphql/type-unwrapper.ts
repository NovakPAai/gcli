import type { GqlTypeRef } from './introspect'

export function isNonNull(typeRef: GqlTypeRef): boolean {
  return typeRef.kind === 'NON_NULL'
}

export function isList(typeRef: GqlTypeRef): boolean {
  return typeRef.kind === 'LIST'
}

export function unwrapNamedType(typeRef: GqlTypeRef): { kind: string; name: string | null } {
  let cur: GqlTypeRef = typeRef
  while (cur.kind === 'NON_NULL' || cur.kind === 'LIST') {
    if (!cur.ofType) break
    cur = cur.ofType
  }
  return { kind: cur.kind, name: cur.name ?? null }
}

export function typeRefToGraphQLVarType(typeRef: GqlTypeRef): string {
  if (typeRef.kind === 'NON_NULL') {
    if (!typeRef.ofType) throw new Error('Invalid NON_NULL type ref: missing ofType')
    return `${typeRefToGraphQLVarType(typeRef.ofType)}!`
  }
  if (typeRef.kind === 'LIST') {
    if (!typeRef.ofType) throw new Error('Invalid LIST type ref: missing ofType')
    return `[${typeRefToGraphQLVarType(typeRef.ofType)}]`
  }
  if (!typeRef.name) throw new Error(`Invalid named type ref: kind=${typeRef.kind} missing name`)
  return typeRef.name
}

export function typeRefToCLIParserHints(typeRef: GqlTypeRef): {
  baseKind: string
  baseName: string | null
  isList: boolean
} {
  const unwrapped = unwrapNamedType(typeRef)
  return {
    baseKind: unwrapped.kind,
    baseName: unwrapped.name,
    isList: typeRef.kind === 'LIST' || (typeRef.ofType ? typeRefToCLIParserHints(typeRef.ofType).isList : false),
  }
}

export function typeRefIsNonNull(typeRef: GqlTypeRef): boolean {
  return typeRef.kind === 'NON_NULL'
}

