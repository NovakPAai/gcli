import type { Command } from 'commander'
import type { GqlCommandSpec, GqlTypeRef } from '../graphql/introspect'
import { typeRefToCLIParserHints } from '../graphql/type-unwrapper'
import { buildOperationDocument, ensureRequiredArgsPresent } from '../graphql/query-builder'
import { buildSelectionSetForReturnType } from '../graphql/type-resolver'
import { executeGraphQL, printCommandResult } from '../runtime/execute'
import { getOrLoadCommandSpecs, createTypeCache } from '../cache/schema-cache'

type ArgValueMap = Record<string, unknown>
const DEFAULT_SELECTION_DEPTH = 1
const DEFAULT_SELECTION_FIELD_LIMIT = 12
const MAX_SELECTION_DEPTH = 4
const MAX_SELECTION_FIELD_LIMIT = 30

function parseBoolean(raw: string): boolean {
  if (raw === 'true') return true
  if (raw === 'false') return false
  throw new Error(`Invalid boolean: ${raw}`)
}

function parseNumber(raw: string, kind: 'Int' | 'Float'): number {
  const n = kind === 'Int' ? parseInt(raw, 10) : parseFloat(raw)
  if (Number.isNaN(n)) throw new Error(`Invalid ${kind}: ${raw}`)
  return n
}

function parseArgValue(typeRef: GqlTypeRef, raw: string): unknown {
  const hints = typeRefToCLIParserHints(typeRef)

  // For list types we accept JSON arrays (MVP).
  if (hints.isList) {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) throw new Error(`Expected JSON array for list arg, got: ${raw}`)
    return parsed
  }

  // Scalars/enums come from introspection as base kind SCALAR/ENUM with baseName.
  // For enums/IDs we keep string.
  switch (hints.baseKind) {
    case 'SCALAR': {
      const base = hints.baseName
      if (base === 'Int') return parseNumber(raw, 'Int')
      if (base === 'Float') return parseNumber(raw, 'Float')
      if (base === 'Boolean') return parseBoolean(raw)
      // ID/String => keep as string
      return raw
    }
    case 'ENUM':
      return raw
    case 'INPUT_OBJECT':
      return JSON.parse(raw)
    default:
      // Best-effort fallback: JSON for input objects, string otherwise
      if (hints.baseKind === 'INPUT_OBJECT') return JSON.parse(raw)
      return raw
  }
}

function toOptionFlagName(argName: string): string {
  // commander uses `--foo-bar` style; GraphQL arg names are usually snake_case or camelCase.
  return `--${argName} <${argName}>`
}

function toDynamicCliCommandName(spec: GqlCommandSpec): string {
  return spec.operationType === 'mutation' ? `mut_${spec.name}` : `query_${spec.name}`
}

function parseIntInRange(params: {
  raw: unknown
  fallback: number
  min: number
  max: number
  optionName: string
}): number {
  const value = params.raw
  if (value === undefined || value === null || String(value).trim() === '') return params.fallback
  const n = parseInt(String(value), 10)
  if (Number.isNaN(n) || n < params.min || n > params.max) {
    throw new Error(`${params.optionName} must be an integer in range [${params.min}, ${params.max}]`)
  }
  return n
}

export async function registerDynamicOperationCommands(params: {
  program: Command
  endpoint: string
  token?: string
  profileName: string
}): Promise<void> {
  const { program, endpoint, token, profileName } = params

  const commandSpecs = await getOrLoadCommandSpecs({
    profileName,
    profile: { endpoint, token },
  })

  const typeCache = createTypeCache(profileName)

  for (const spec of commandSpecs) {
    const cliCommandName = toDynamicCliCommandName(spec)
    const cmd = program
      .command(cliCommandName)
      .description(spec.description ?? '')

    for (const arg of spec.args) {
      const hints = typeRefToCLIParserHints(arg.typeRef)
      const required = arg.typeRef.kind === 'NON_NULL'

      const optionDesc = required
        ? `Required. ${hints.isList ? 'JSON array' : hints.baseKind === 'INPUT_OBJECT' ? 'JSON' : 'value'}`
        : `Optional. ${hints.isList ? 'JSON array' : hints.baseKind === 'INPUT_OBJECT' ? 'JSON' : 'value'}`

      // Commander options are string-based; we parse after commander parsing.
      if (required) {
        cmd.requiredOption(toOptionFlagName(arg.name), optionDesc)
      } else {
        cmd.option(toOptionFlagName(arg.name), optionDesc)
      }
    }

    cmd.option(
      '--selection-depth <n>',
      `Selection depth for object fields [1-${MAX_SELECTION_DEPTH}]`,
      String(DEFAULT_SELECTION_DEPTH)
    )
    cmd.option(
      '--selection-field-limit <n>',
      `Max fields per object level [1-${MAX_SELECTION_FIELD_LIMIT}]`,
      String(DEFAULT_SELECTION_FIELD_LIMIT)
    )

    cmd.action(async (opts: Record<string, unknown>) => {
      // commander passes options as an object; we map them into providedArgs.
      const providedArgs: ArgValueMap = {}
      for (const arg of spec.args) {
        const raw = opts[arg.name]
        if (raw === undefined) continue
        providedArgs[arg.name] = parseArgValue(arg.typeRef, String(raw))
      }

      // Ensure required args exist (by introspection).
      ensureRequiredArgsPresent({ command: spec, providedArgs })

      const selectionDepth = parseIntInRange({
        raw: opts.selectionDepth,
        fallback: DEFAULT_SELECTION_DEPTH,
        min: 1,
        max: MAX_SELECTION_DEPTH,
        optionName: '--selection-depth',
      })
      const selectionFieldLimit = parseIntInRange({
        raw: opts.selectionFieldLimit,
        fallback: DEFAULT_SELECTION_FIELD_LIMIT,
        min: 1,
        max: MAX_SELECTION_FIELD_LIMIT,
        optionName: '--selection-field-limit',
      })

      const selectionSet = await buildSelectionSetForReturnType({
        endpoint,
        token,
        returnTypeRef: spec.returnTypeRef,
        cache: typeCache,
        selectionDepth,
        selectionFieldLimit,
      })

      const { query, variables } = buildOperationDocument({
        operationType: spec.operationType,
        operationName: spec.name,
        command: spec,
        providedArgs,
        selectionSet,
      })

      const data = await executeGraphQL({ endpoint, token, query, variables })
      printCommandResult({ data, command: spec })
    })
  }
}

