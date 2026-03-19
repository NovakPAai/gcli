import type { Command } from 'commander'
import { addOrUpdateProfile, listProfiles, setActiveProfile } from './profile-store'

export function registerProfileCommands(program: Command): void {
  const profiles = program.command('profiles').description('Manage GraphQL profiles')

  profiles
    .command('add')
    .description('Add or update a profile')
    .argument('<name>', 'Profile name')
    .requiredOption('--endpoint <url>', 'GraphQL endpoint URL')
    .option('--token <token>', 'Bearer token (Authorization header)')
    .action((name: string, options: { endpoint: string; token?: string }) => {
      addOrUpdateProfile({
        name,
        profile: {
          endpoint: options.endpoint,
          token: options.token,
        },
      })
      // eslint-disable-next-line no-console
      console.log(`Saved profile: ${name}`)
    })

  profiles
    .command('list')
    .description('List profiles')
    .action(() => {
      const items = listProfiles()
      if (!items.length) {
        // eslint-disable-next-line no-console
        console.log('No profiles yet.')
        return
      }
      for (const it of items) {
        // eslint-disable-next-line no-console
        console.log(`- ${it.name}: ${it.profile.endpoint}`)
      }
    })

  program
    .command('use')
    .description('Set active profile')
    .argument('<name>', 'Profile name')
    .action((name: string) => {
      setActiveProfile({ name })
      // eslint-disable-next-line no-console
      console.log(`Active profile: ${name}`)
    })
}

