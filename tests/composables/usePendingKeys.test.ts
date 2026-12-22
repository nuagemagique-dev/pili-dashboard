// usePendingKeys: actions that run per row. Each key is pending on its own, and a pending key does not run twice.
// Run: `vp test run tests/composables/usePendingKeys.test.ts`.
import { describe, expect, it, vi } from 'vite-plus/test'
import { usePendingKeys } from '~/composables/usePendingKeys'

const deferred = () => {
  let resolve: (value: string) => void = () => {}
  let reject: (reason: Error) => void = () => {}
  const promise = new Promise<string>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('usePendingKeys', () => {
  it('is pending while the action runs, and gives its result', async () => {
    const { isPending, run } = usePendingKeys()
    const work = deferred()
    const running = run('a', () => work.promise)
    expect(isPending('a')).toBe(true)
    work.resolve('done')
    await expect(running).resolves.toBe('done')
    expect(isPending('a')).toBe(false)
  })

  it('does not run a pending key a second time', async () => {
    const { run } = usePendingKeys()
    const work = deferred()
    const second = vi.fn<() => Promise<string>>()
    const running = run('a', () => work.promise)
    await expect(run('a', second)).resolves.toBeUndefined()
    expect(second).not.toHaveBeenCalled()
    work.resolve('done')
    await running
  })

  it('keeps the other keys pending when one ends', async () => {
    const { isPending, run } = usePendingKeys()
    const [first, second] = [deferred(), deferred()]
    const runs = [run('a', () => first.promise), run('b', () => second.promise)]
    first.resolve('done')
    await runs[0]
    expect([isPending('a'), isPending('b')]).toEqual([false, true])
    second.resolve('done')
    await runs[1]
    expect(isPending('b')).toBe(false)
  })

  it('frees the key after a failure, which goes to the caller', async () => {
    const { isPending, run } = usePendingKeys()
    const work = deferred()
    const running = run('a', () => work.promise)
    work.reject(new Error('network'))
    await expect(running).rejects.toThrow('network')
    expect(isPending('a')).toBe(false)
    await expect(run('a', () => Promise.resolve('again'))).resolves.toBe('again')
  })
})
