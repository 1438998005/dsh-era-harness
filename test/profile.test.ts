import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { parseEmueraConfig, configGetBoolean } from '../src/domain/profile/config.ts'
import { parseAlsEntries, parseCsvEntries } from '../src/domain/profile/csv.ts'
import { parseDimFile } from '../src/domain/profile/dim.ts'
import { ERA_ROOT_NOT_FOUND, profileProject } from '../src/domain/profile/profiler.ts'
import { EraFileError } from '../src/domain/read-erb.ts'
import { formatProfile, toProfileReport } from '../src/tools/profile.ts'

const CONFIG = [
  '; comment line',
  'USELAZYLOADING:YES',
  'MINIMUM WARNING LEVEL:0',
  'USE ERD:NO',
  'USE _RENAME.CSV FILE:YES',
  'SEARCH SUBFOLDERS:YES',
  '',
].join('\r\n')

const DIM = [
  '#DIM CONST NOW_VERSION = "0.00"',
  '#DIM CONST eraTW_Version = "4.981"',
  '#DIM CONST eraTW_SubVersion = "画蛇添足"',
  '#DIM CONST SOME_NUMBER = 3',
  '#DIM OTHER_ARRAY, 10',
  '',
].join('\r\n')

const CFLAG_ALS = ['0,体力', '1,気力', ''].join('\n')
const CFLAG_CSV = ['0,体力,100', '1,気力,80', '2,満足度,50', ''].join('\n')

const CP932_ERB = Buffer.from('5052494e54464f524d20' + '82b182f182c982bf82cd', 'hex')

let root: string

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-era-profile-'))
  await writeFile(join(root, 'emuera.config'), CONFIG)
  await writeFile(join(root, 'lazyloading.cfg'), ['; comment', 'ERB\\A', 'ERB\\B', ''].join('\n'))
  await writeFile(join(root, 'emuera.exe'), '')
  await mkdir(join(root, 'ERB', 'A'), { recursive: true })
  await mkdir(join(root, 'ERB', 'B'), { recursive: true })
  await mkdir(join(root, 'ERB', '口上・メッセージ関連', '個人口上', 'CharA'), { recursive: true })
  await mkdir(join(root, 'ERB', '魔改内容'), { recursive: true })
  await mkdir(join(root, 'CSV', 'Chara'), { recursive: true })
  await writeFile(join(root, 'ERB', 'DIM.ERH'), DIM)
  await writeFile(
    join(root, 'ERB', 'A', 'SAMPLE.ERB'),
    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('; メモ\n', 'utf8')]),
  )
  await writeFile(join(root, 'ERB', 'B', 'OTHER.erb'), CP932_ERB)
  await writeFile(join(root, 'ERB', '口上・メッセージ関連', '個人口上', 'CharA', 'x.ERB'), '; x\n')
  await writeFile(join(root, 'ERB', '魔改内容', 'y.ERB'), '; y\n')
  await writeFile(join(root, 'CSV', 'CFLAG.als'), CFLAG_ALS)
  await writeFile(join(root, 'CSV', 'CFLAG.csv'), CFLAG_CSV)
  await writeFile(join(root, 'CSV', 'Chara', '001.csv'), '0,テスト\n')
  await writeFile(join(root, 'CSV', '_Rename.csv'), '0,置換\n')
})

after(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('parseEmueraConfig', () => {
  it('skips comments and keeps the last duplicate value', () => {
    const config = parseEmueraConfig('A:1\n; x\n# y\nA:2\n\n')
    assert.deepEqual(config.lookup, { A: '2' })
    assert.equal(configGetBoolean(config, 'a'), undefined)
  })

  it('reads YES/NO flags case-insensitively', () => {
    const config = parseEmueraConfig(CONFIG)
    assert.equal(configGetBoolean(config, 'uselazyloading'), true)
    assert.equal(configGetBoolean(config, 'USE ERD'), false)
  })
})

describe('parseCsvEntries / parseAlsEntries', () => {
  it('keeps only the first two columns of a csv', () => {
    assert.deepEqual(parseCsvEntries(CFLAG_CSV), [
      { id: 0, name: '体力' },
      { id: 1, name: '気力' },
      { id: 2, name: '満足度' },
    ])
  })

  it('parses an als row list', () => {
    assert.deepEqual(parseAlsEntries(CFLAG_ALS), [
      { id: 0, name: '体力' },
      { id: 1, name: '気力' },
    ])
  })

  it('keeps commas inside quoted csv names', () => {
    assert.deepEqual(parseCsvEntries('0,"name, with comma",extra\n'), [
      { id: 0, name: 'name, with comma' },
    ])
    assert.deepEqual(parseCsvEntries('0,"say ""hi""",extra\n'), [
      { id: 0, name: 'say "hi"' },
    ])
  })
})

describe('parseDimFile', () => {
  it('extracts CONST names and values, counting every DIM line', () => {
    const dim = parseDimFile(DIM, 'DIM.ERH')
    assert.equal(dim.dimCount, 5)
    assert.deepEqual(dim.constants.map(c => c.name), [
      'NOW_VERSION',
      'eraTW_Version',
      'eraTW_SubVersion',
      'SOME_NUMBER',
    ])
    assert.equal(dim.constants[1]?.value, '"4.981"')
  })
})

describe('profileProject', () => {
  it('profiles the tree', async () => {
    const profile = await profileProject(root, { encodingSampleCount: 10 })
    assert.equal(profile.engine.configFound, true)
    assert.deepEqual(profile.engine.exeFiles, ['emuera.exe'])
    assert.equal(profile.engine.lazyLoadingEntries.length, 2)
    assert.equal(profile.scale.erbFileCount, 4)
    assert.equal(profile.scale.csvFileCount, 3)
    assert.deepEqual(profile.variant, {
      nowVersion: '0.00',
      eraVersion: '4.981',
      subVersion: '画蛇添足',
    })
    assert.deepEqual(profile.koujo, { present: true, personalDirCount: 1 })
    assert.equal(profile.modding.moddingDirPresent, true)
    assert.equal(profile.characters.charaCsvCount, 1)
    assert.deepEqual(profile.encoding, {
      sampledFiles: 4,
      utf8Bom: 1,
      utf8: 2,
      cp932: 1,
      unknown: 0,
    })
  })

  it('reports variable families with csv names preferred', async () => {
    const profile = await profileProject(root, { maxSampleNames: 2 })
    const cflag = profile.variableFamilies.find(family => family.name === 'CFLAG')
    assert.deepEqual(cflag, {
      name: 'CFLAG',
      alsEnumCount: 2,
      csvEnumCount: 3,
      sampleNames: ['体力', '気力'],
    })
  })

  it('derives policy hints from config and layout', async () => {
    const profile = await profileProject(root)
    const text = profile.hints.join('\n')
    assert.match(text, /懒加载已开启/)
    assert.match(text, /最低警告等级 0/)
    assert.match(text, /口上系统存在（個人口上 1 个角色目录）/)
    assert.match(text, /魔改内容目录存在/)
    assert.match(text, /同时存在 \.als\/\.csv/)
    assert.match(text, /CP932 文件/)
    // `_Rename.csv` is a `[[名字]]` text macro, not an identifier rename; the
    // hint used to claim the opposite, which would send a rename task hunting
    // for a symbol table that does not exist.
    assert.match(text, /它不是标识符重命名/)
  })

  it('resolves the {NOW_VERSION} placeholder inside the sub-version', async () => {
    const mini = await mkdtemp(join(tmpdir(), 'dsh-era-sub-'))
    try {
      await mkdir(join(mini, 'ERB'), { recursive: true })
      await writeFile(
        join(mini, 'ERB', 'DIM.ERH'),
        ['#DIM CONST NOW_VERSION = "20261112"', '#DIM CONST eraTW_SubVersion = "画蛇添足CH{NOW_VERSION}"', ''].join('\n'),
      )
      const profile = await profileProject(mini)
      assert.equal(profile.variant?.nowVersion, '20261112')
      assert.equal(profile.variant?.subVersion, '画蛇添足CH20261112')
    } finally {
      await rm(mini, { recursive: true, force: true })
    }
  })

  it('rejects a missing root with a stable code', async () => {
    await assert.rejects(
      () => profileProject(join(root, 'nope')),
      (error: unknown) => error instanceof EraFileError && error.code === ERA_ROOT_NOT_FOUND,
    )
  })
})

describe('toProfileReport / formatProfile', () => {
  it('caps rows and renders a readable page', async () => {
    const profile = await profileProject(root)
    const report = toProfileReport(profile, 2, 1)
    assert.equal(report.directories.length, 2)
    // (root) for DIM.ERH plus A, B, 口上・メッセージ関連, 魔改内容
    assert.equal(report.directoryCount, 5)
    assert.equal(report.variableFamilies.length, 1)
    assert.equal(report.familyCount, 1)
    assert.equal(report.engine.lazyLoadingCount, 2)

    const text = formatProfile(report)
    assert.match(text, /^.*profile @ /)
    assert.match(text, /engine: emuera\.exe · config found · lazyloading 2 entries · eraTW 4\.981, sub 画蛇添足, NOW_VERSION 0\.00/)
    assert.match(text, /scale: 4 ERB, 3 CSV, 0\.0 MB under ERB\//)
    assert.match(text, /encoding sample: 4 files → utf8-bom 1, utf8 2, cp932 1, unknown 0/)
    assert.match(text, /directories \(5 total\):/)
    assert.match(text, /variable families \(1 total\):/)
    assert.match(text, /- 懒加载已开启/)
  })
})
