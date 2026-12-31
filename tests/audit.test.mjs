import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (name) => readFileSync(path.join(root, name), 'utf8')
const migrationsDirectory = path.join(root, 'supabase/migrations')
const migrations = () => readdirSync(migrationsDirectory).filter((name) => name.endsWith('.sql')).sort()

test('un lockfile npm est présent', () => {
  assert.ok(existsSync(path.join(root, 'package-lock.json')))
})

test('toutes les migrations SQL sont documentées', () => {
  const readme = read('README.md')
  for (const migration of migrations()) {
    assert.ok(readme.includes(migration), `${migration} est absent du README`)
  }
})

test('les workflows utilisent npm ci sans configuration Supabase en dur', () => {
  for (const name of ['ci.yml', 'simulate-game.yml', 'deploy-pages.yml']) {
    const workflow = read(`.github/workflows/${name}`)
    assert.match(workflow, /npm ci/, `${name} doit utiliser npm ci`)
    assert.ok(!workflow.includes('sb_publishable_'), `${name} contient une clé Supabase en dur`)
    assert.ok(!workflow.includes('supabase.co'), `${name} contient une URL Supabase en dur`)
  }
})

test('le stockage privé des rôles active RLS', () => {
  const sql = migrations().map((name) => read(`supabase/migrations/${name}`)).join('\n')
  assert.match(sql, /alter table private\.round_roles enable row level security;/i)
})
