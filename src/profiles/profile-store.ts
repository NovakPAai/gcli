import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

export type Profile = {
  endpoint: string
  token?: string
}

export type ProfilesFile = {
  version: 1
  activeProfile?: string
  profiles: Record<string, Profile>
}

const DEFAULT_VERSION = 1

function getGcliHome(): string {
  return process.env.GCLI_HOME ? process.env.GCLI_HOME : path.join(os.homedir(), '.gcli')
}

function getProfilesPath(): string {
  return path.join(getGcliHome(), 'profiles.json')
}

export function loadProfiles(): ProfilesFile {
  const p = getProfilesPath()
  if (!fs.existsSync(p)) {
    return { version: DEFAULT_VERSION, activeProfile: undefined, profiles: {} }
  }
  const txt = fs.readFileSync(p, 'utf8')
  if (!txt.trim()) return { version: DEFAULT_VERSION, activeProfile: undefined, profiles: {} }
  const parsed = JSON.parse(txt) as ProfilesFile
  if (!parsed?.profiles) return { version: DEFAULT_VERSION, activeProfile: undefined, profiles: {} }
  return parsed
}

export function saveProfiles(data: ProfilesFile): void {
  const dir = path.dirname(getProfilesPath())
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(getProfilesPath(), JSON.stringify(data, null, 2), 'utf8')
}

export function addOrUpdateProfile(params: { name: string; profile: Profile }): void {
  const { name, profile } = params
  const data = loadProfiles()
  data.profiles[name] = profile
  data.version = DEFAULT_VERSION
  saveProfiles(data)
}

export function listProfiles(): Array<{ name: string; profile: Profile }> {
  const data = loadProfiles()
  return Object.entries(data.profiles).map(([name, profile]) => ({ name, profile }))
}

export function setActiveProfile(params: { name: string }): void {
  const data = loadProfiles()
  if (!data.profiles[params.name]) {
    throw new Error(`Unknown profile: ${params.name}`)
  }
  data.activeProfile = params.name
  saveProfiles(data)
}

export function getActiveProfile(params: { required: true }): { name: string; profile: Profile }
export function getActiveProfile(params?: { required?: boolean }): { name: string; profile: Profile } | undefined {
  const data = loadProfiles()
  const name = data.activeProfile
  if (!name) return params?.required ? (() => { throw new Error('No active profile. Run `gcli use <profile>`') })() : undefined
  const profile = data.profiles[name]
  if (!profile) {
    if (params?.required) throw new Error(`Active profile not found: ${name}`)
    return undefined
  }
  return { name, profile }
}

