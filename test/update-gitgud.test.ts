/**
 * GitGud (GitLab API v4 archive) source tests with an injected fake fetch:
 * URL encoding, request options, tar extraction, error mapping, no real network.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { UPDATE_ERROR_CODES, UpdateError } from '../src/domain/update/errors.ts'
import {
  buildGitLabArchiveUrl,
  buildGitLabProjectApiBase,
  createUpdateSource,
  GitGudSource,
} from '../src/domain/update/source.ts'
import { buildTarGz } from './update-fixture.ts'

interface FetchCall {
  url: string
  init: RequestInit | undefined
}

function asFetch(fn: (url: string, init?: RequestInit) => Promise<Response>): typeof fetch {
  return fn as unknown as typeof fetch
}

describe('GitGud source URLs', () => {
  test('builds encoded project archive URLs and project API bases', () => {
    assert.equal(
      buildGitLabArchiveUrl(),
      'https://gitgud.io/api/v4/projects/era-games-zh%2Ftouhou%2Feratw-sub-modding/repository/archive.tar.gz?sha=develop',
    )
    assert.equal(buildGitLabProjectApiBase(), 'https://gitgud.io/api/v4/projects/era-games-zh%2Ftouhou%2Feratw-sub-modding')
    assert.equal(
      buildGitLabArchiveUrl({ host: 'https://example.test/', projectPath: 'a/b c', branch: 'feature/x' }),
      'https://example.test/api/v4/projects/a%2Fb%20c/repository/archive.tar.gz?sha=feature%2Fx',
    )
    assert.equal(
      buildGitLabProjectApiBase({ host: 'https://example.test/', projectPath: 'a/b c' }),
      'https://example.test/api/v4/projects/a%2Fb%20c',
    )
  })

  test('rejects illegal branch names and keeps descriptor fields', () => {
    assert.throws(
      () => new GitGudSource({ branch: 'bad branch!' }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_SOURCE,
    )
    const source = new GitGudSource({ branch: 'release/1.2', host: 'https://example.test', projectPath: 'grp/proj' })
    assert.deepEqual(source.descriptor, {
      kind: 'gitgud',
      url: 'https://example.test/grp/proj',
      branch: 'release/1.2',
    })
    assert.equal(source.archiveUrl, 'https://example.test/api/v4/projects/grp%2Fproj/repository/archive.tar.gz?sha=release%2F1.2')
  })
})

describe('GitGud source fetch', () => {
  test('fetches archive with accept header, strips root dir, caches extraction, disposes', async () => {
    const calls: FetchCall[] = []
    const gz = buildTarGz([
      { path: 'eratw-sub-modding-develop/', type: 'dir' },
      { path: 'eratw-sub-modding-develop/ERB/DIM.ERH', content: 'NOW_VERSION = 20261220\n' },
      { path: 'eratw-sub-modding-develop/ERB/a.erb', content: 'PRINTL hi\n' },
    ])
    const fakeFetch = asFetch(async (url, init) => {
      calls.push({ url, init })
      return new Response(gz as unknown as BodyInit, { status: 200 })
    })
    const source = new GitGudSource({ fetchImpl: fakeFetch, timeoutMs: 5000 })
    const files = await source.listFiles()
    assert.deepEqual([...files.keys()].sort(), ['ERB/DIM.ERH', 'ERB/a.erb'])
    assert.equal((await source.readFile('ERB/a.erb')).toString('utf8'), 'PRINTL hi\n')
    await source.listFiles()
    await source.readFile('ERB/DIM.ERH')
    assert.equal(calls.length, 1, 'archive is fetched and extracted once')
    assert.equal(calls[0]!.url, buildGitLabArchiveUrl())
    const headers = calls[0]!.init?.headers as Record<string, string> | undefined
    assert.equal(headers?.accept, 'application/octet-stream')
    assert.ok(calls[0]!.init?.signal !== undefined, 'timeout signal is passed')
    await assert.rejects(
      () => source.readFile('ERB/missing.erb'),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_PATH,
    )
    await source.dispose?.()
  })

  test('maps HTTP errors and network failures to readable GITGUD errors', async () => {
    const cases: Array<{ status: number; pattern: RegExp }> = [
      { status: 403, pattern: /这个更新源打不开了.*HTTP 403/ },
      { status: 404, pattern: /这个更新源打不开了.*HTTP 404/ },
      { status: 500, pattern: /社区服务器返回错误.*HTTP 500/ },
    ]
    for (const item of cases) {
      const source = new GitGudSource({
        fetchImpl: asFetch(async () => new Response('nope', { status: item.status })),
      })
      await assert.rejects(
        () => source.listFiles(),
        (error: unknown) => {
          assert.ok(error instanceof UpdateError)
          assert.equal(error.code, UPDATE_ERROR_CODES.GITGUD)
          assert.match(error.message, item.pattern)
          return true
        },
      )
      await source.dispose?.()
    }

    const network = new GitGudSource({
      fetchImpl: asFetch(async () => { throw new Error('ECONNREFUSED fake') }),
    })
    await assert.rejects(
      () => network.listFiles(),
      (error: unknown) => {
        assert.ok(error instanceof UpdateError)
        assert.equal(error.code, UPDATE_ERROR_CODES.GITGUD)
        assert.match(error.message, /连不上社区服务器/)
        assert.match(error.message, /ECONNREFUSED fake/)
        assert.match(error.message, /本地目录或 \.tar\.gz/)
        return true
      },
    )

    const empty = new GitGudSource({ fetchImpl: asFetch(async () => new Response(null, { status: 200 })) })
    await assert.rejects(
      () => empty.listFiles(),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.GITGUD && /空响应/.test(error.message),
    )
  })

  test('createUpdateSource defaults to GitGud develop when no localPath is given', async () => {
    const source = await createUpdateSource({ gameRoot: 'C:/era-root' })
    assert.equal(source.descriptor.kind, 'gitgud')
    assert.equal(source.descriptor.branch, 'develop')
    assert.equal(source.descriptor.url, 'https://gitgud.io/era-games-zh/touhou/eratw-sub-modding')
    await source.dispose?.()
  })
})