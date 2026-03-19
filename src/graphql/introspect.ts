export type GqlTypeRef = {
  kind: string
  name?: string | null
  ofType?: GqlTypeRef | null
}

export type GqlArgSpec = {
  name: string
  description: string | null
  typeRef: GqlTypeRef
}

export type GqlCommandSpec = {
  operationType: 'query' | 'mutation'
  name: string
  description: string | null
  args: GqlArgSpec[]
  // Return type of the field (unwrapped later where needed)
  returnTypeRef: GqlTypeRef
}

function typeRefSelection(depth: number): string {
  // Produces a nested `ofType { ... }` selection for GraphQL introspection types.
  if (depth <= 0) return ''
  if (depth === 1) return `kind name`
  return `kind name ofType { ${typeRefSelection(depth - 1)} }`
}

// MVP: для GraphQL arg/return типов обычно хватает 2-3 уровней обёрток (NON_NULL/LIST).
// Слишком большая глубина может упираться в query depth limit у некоторых public API.
const DEFAULT_TYPE_REF_DEPTH = 4

const INTROSPECT_ROOT_FIELDS = (rootTypeName: string, typeRefDepth: number) => `
  query {
    __type(name: "${rootTypeName}") {
      fields {
        name
        description
        args {
          name
          description
          type {
            ${typeRefSelection(typeRefDepth)}
          }
        }
        type {
          ${typeRefSelection(typeRefDepth)}
        }
      }
    }
  }
`

const SAFE_JSON_HEADERS = {
  'Content-Type': 'application/json',
}

export async function introspectQueryFields(params: {
  endpoint: string
  token?: string
}): Promise<GqlCommandSpec[]> {
  return introspectRootFields({
    endpoint: params.endpoint,
    token: params.token,
    rootTypeName: 'Query',
    operationType: 'query',
  })
}

export async function introspectMutationFields(params: {
  endpoint: string
  token?: string
}): Promise<GqlCommandSpec[]> {
  return introspectRootFields({
    endpoint: params.endpoint,
    token: params.token,
    rootTypeName: 'Mutation',
    operationType: 'mutation',
  })
}

export async function introspectRootFields(params: {
  endpoint: string
  token?: string
  rootTypeName: 'Query' | 'Mutation'
  operationType: 'query' | 'mutation'
}): Promise<GqlCommandSpec[]> {
  const { endpoint, token } = params
  const query = INTROSPECT_ROOT_FIELDS(params.rootTypeName, DEFAULT_TYPE_REF_DEPTH)

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      ...SAFE_JSON_HEADERS,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ query }),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`GraphQL introspection failed: HTTP ${res.status} ${text}`.trim())
  }

  const payload = (await res.json()) as any
  if (payload?.errors?.length) {
    throw new Error(`GraphQL introspection failed: ${JSON.stringify(payload.errors[0])}`)
  }

  const fields = payload?.data?.__type?.fields ?? []
  if (!Array.isArray(fields)) return []

  return (fields as any[]).map((field) => {
    const args = (field.args ?? []).map((arg: any) => ({
      name: arg.name,
      description: arg.description ?? null,
      typeRef: arg.type as GqlTypeRef,
    }))

    return {
      operationType: params.operationType,
      name: field.name,
      description: field.description ?? null,
      args,
      returnTypeRef: field.type as GqlTypeRef,
    }
  })
}

export async function introspectType(params: {
  endpoint: string
  token?: string
  typeName: string
  typeRefDepth?: number
}): Promise<{
  kind: string
  name: string | null
  fields?: Array<{ name: string; args?: Array<{ name: string }>; type: GqlTypeRef }>
}> {
  const { endpoint, token, typeName, typeRefDepth = DEFAULT_TYPE_REF_DEPTH } = params
  const query = `
    query($name: String!) {
      __type(name: $name) {
        kind
        name
        fields {
          name
          args { name }
          type {
            ${typeRefSelection(typeRefDepth)}
          }
        }
      }
    }
  `

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      ...SAFE_JSON_HEADERS,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ query, variables: { name: typeName } }),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`GraphQL __type failed: HTTP ${res.status} ${text}`.trim())
  }

  const payload = (await res.json()) as any
  if (payload?.errors?.length) {
    throw new Error(`GraphQL __type failed: ${JSON.stringify(payload.errors[0])}`)
  }

  const t = payload?.data?.__type
  if (!t) throw new Error(`__type(name: "${typeName}") returned null`)

  return {
    kind: t.kind,
    name: t.name ?? null,
    fields: (t.fields ?? []).map((f: any) => ({
      name: f.name,
      args: (f.args ?? []).map((a: any) => ({ name: a.name })),
      type: f.type as GqlTypeRef,
    })),
  }
}

