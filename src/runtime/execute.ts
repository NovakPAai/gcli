import type { GqlCommandSpec } from '../graphql/introspect'

export async function executeGraphQL(params: {
  endpoint: string
  token?: string
  query: string
  variables?: Record<string, unknown>
}): Promise<any> {
  const { endpoint, token, query, variables = {} } = params

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ query, variables }),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`GraphQL request failed: HTTP ${res.status} ${text}`.trim())
  }

  const payload = (await res.json()) as any
  if (payload?.errors?.length) {
    // Keep it compact: GraphQL errors can be large.
    const first = payload.errors[0]
    const msg = typeof first?.message === 'string' ? first.message : JSON.stringify(first)
    throw new Error(`GraphQL error: ${msg}`)
  }

  return payload?.data
}

export function printCommandResult(params: { data: any; command: GqlCommandSpec }): void {
  const value = params.data?.[params.command.name]
  if (value === undefined) {
    // Fall back: print full data to avoid hiding issues.
    process.stdout.write(JSON.stringify(params.data, null, 2) + '\n')
    return
  }
  process.stdout.write(JSON.stringify(value, null, 2) + '\n')
}

