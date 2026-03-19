import type { GqlCommandSpec, GqlTypeRef } from './introspect'
import { typeRefToGraphQLVarType } from './type-unwrapper'

export function buildVariables(params: {
  command: GqlCommandSpec
  providedArgs: Record<string, unknown>
}): Record<string, unknown> {
  const { command, providedArgs } = params
  const variables: Record<string, unknown> = {}

  for (const arg of command.args) {
    if (providedArgs[arg.name] === undefined) continue
    variables[arg.name] = providedArgs[arg.name]
  }

  return variables
}

export function buildOperationDocument(params: {
  operationType: 'query' | 'mutation'
  operationName: string
  command: GqlCommandSpec
  providedArgs: Record<string, unknown>
  selectionSet: string | null
}): { query: string; variables: Record<string, unknown> } {
  const { operationType, operationName, command, providedArgs, selectionSet } = params

  // Only include variables for provided args to avoid "required variable not provided".
  const providedArgNames = new Set(Object.keys(providedArgs))

  const variableDefinitions = command.args
    .filter((a) => providedArgNames.has(a.name))
    .map((a) => `$${a.name}: ${typeRefToGraphQLVarType(a.typeRef)}`)

  const varDefStr = variableDefinitions.length ? `(${variableDefinitions.join(', ')})` : ''

  const fieldArgs = command.args
    .filter((a) => providedArgNames.has(a.name))
    .map((a) => `${a.name}: $${a.name}`)

  const fieldArgStr = fieldArgs.length ? `(${fieldArgs.join(', ')})` : ''

  const selection = selectionSet ?? ''
  const fieldSelection = selection ? `${command.name}${fieldArgStr} ${selection}` : `${command.name}${fieldArgStr}`

  const operationBlock = `${operationType} ${operationName}${varDefStr} {\n  ${fieldSelection}\n}`

  const variables = buildVariables({ command, providedArgs })
  return { query: operationBlock, variables }
}

export function isArgProvided(command: GqlCommandSpec, argName: string, providedArgs: Record<string, unknown>): boolean {
  return Object.prototype.hasOwnProperty.call(providedArgs, argName) && providedArgs[argName] !== undefined
}

export function ensureRequiredArgsPresent(params: {
  command: GqlCommandSpec
  providedArgs: Record<string, unknown>
}): void {
  const { command, providedArgs } = params
  for (const arg of command.args) {
    if (arg.typeRef.kind !== 'NON_NULL') continue
    if (providedArgs[arg.name] === undefined) {
      throw new Error(`Missing required argument: ${arg.name}`)
    }
  }
}

