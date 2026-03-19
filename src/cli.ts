#!/usr/bin/env node
import { Command } from 'commander'
import { getActiveProfile } from './profiles/profile-store'
import { registerProfileCommands } from './profiles/commands'
import { getOrLoadCommandSpecs } from './cache/schema-cache'
import { registerDynamicOperationCommands } from './commands/registry'
import { searchCommands } from './search/command-search'

async function main() {
  const program = new Command()
  program.name('gcli').description('GraphQL introspection to CLI').version('0.0.1')

  registerProfileCommands(program)

  program
    .command('commands')
    .description('List available Query/Mutation operations from active profile')
    .option('--refresh-schema', 'Force re-introspection and refresh cache')
    .option('--search <text>', 'Search commands using BM25 ranking')
    .option('--top <n>', 'Maximum number of search results', '10')
    .option('--operation <kind>', 'Filter by operation kind: query|mutation|all', 'all')
    .action(async (options: { refreshSchema?: boolean; search?: string; top?: string; operation?: string }) => {
      const active = getActiveProfile({ required: true })
      const specs = await getOrLoadCommandSpecs({
        profileName: active.name,
        profile: active.profile,
        refresh: Boolean(options.refreshSchema),
      })

      const operationKind = (options.operation ?? 'all').toLowerCase()
      if (!new Set(['query', 'mutation', 'all']).has(operationKind)) {
        throw new Error('Invalid --operation. Expected one of: query, mutation, all')
      }
      const filteredByKind = specs.filter((s) => operationKind === 'all' || s.operationType === operationKind)

      const shown = options.search
        ? searchCommands({
            commands: filteredByKind,
            queryText: options.search,
            top: parseInt(options.top ?? '10', 10),
          })
        : filteredByKind

      for (const s of shown) {
        const cliName = s.operationType === 'mutation' ? `mut_${s.name}` : `query_${s.name}`
        const args = s.args.map((a) => a.name).join(', ')
        const desc = s.description ? ` - ${s.description}` : ''
        // eslint-disable-next-line no-console
        console.log(`${cliName}(${args})${desc}`)
      }
    })

  const argv = process.argv.slice(2)
  const first = argv[0]

  const globalCommands = new Set(['profiles', 'commands', 'use'])

  if (first && !globalCommands.has(first) && !first.startsWith('-')) {
    const active = getActiveProfile({ required: true })
    // Register operation commands dynamically so commander can parse them.
    await registerDynamicOperationCommands({
      program,
      endpoint: active.profile.endpoint,
      token: active.profile.token,
      profileName: active.name,
    })
  } else if (!first) {
    // eslint-disable-next-line no-console
    program.help()
  }

  await program.parseAsync(process.argv)
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})

