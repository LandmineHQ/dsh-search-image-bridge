import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('manifest and patch identify one bundle and expose required resources', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.name, '@local/dsh-search-image-bridge')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.equal(manifest.exports['./client'], './client.js')
  assert.equal(manifest.exports['./icon'], './icon.svg')
  assert.equal(manifest.scripts.test, 'node --test --test-isolation=none test/*.test.js')
  const patch = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.match(patch, /id: dsh-search-image-bridge/u)
  assert.match(patch, /name: '@local\/dsh-search-image-bridge'/u)
})

test('manifest files include every Host runtime module', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  for (const file of ['index.js', 'client.js', 'endpoint.js', 'http.js', 'providers.js', 'routing.js', 'search.js', 'images.js', 'image-inputs.js', 'cordis.patch.yml', 'locale/*.json', 'docs', 'icon.svg']) {
    assert.ok(manifest.files.includes(file), `${file} is exported for packaging`)
  }
})

test('bundle metadata uses the requested name and single-image detail documents', async () => {
  const en = JSON.parse(await readFile(new URL('../locale/en.json', import.meta.url), 'utf8'))
  const zh = JSON.parse(await readFile(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  assert.equal(en.meta.title, 'Search & image bridge')
  assert.equal(zh.meta.title, '搜索与生图桥接')
  assert.equal(en.meta.detail, 'docs/DETAIL.md')
  assert.equal(zh.meta.detail, 'docs/DETAIL.zh.md')
  for (const document of ['DETAIL.md', 'DETAIL.zh.md']) {
    const text = await readFile(new URL(`../docs/${document}`, import.meta.url), 'utf8')
    assert.match(text, /^!\[[^\]]+\]\(preview\.svg\)\n$/u)
  }
})
