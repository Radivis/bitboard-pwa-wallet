import { createServer } from 'node:http'
import { expect, test } from '@playwright/test'
import vercelConfig from '../../vercel.json' with { type: 'json' }

const deployedPolicy = vercelConfig.headers
  .find((rule) => rule.source === '/(.*)')?.headers
  .find((header) => header.key === 'Content-Security-Policy')?.value

test('enforcing deployment CSP permits an app image and blocks cross-origin image and script loads', async ({
  page,
  request,
}) => {
  const requests: string[] = []
  const fixtureServer = createServer((incoming, response) => {
    requests.push(incoming.url ?? '')
    if (incoming.url === '/fixture.js') {
      response.writeHead(200, { 'Content-Type': 'text/javascript' }).end('void 0')
    } else {
      response.writeHead(200, { 'Content-Type': 'image/svg+xml' })
        .end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>')
    }
  })
  await new Promise<void>((resolve, reject) => {
    fixtureServer.once('error', reject)
    fixtureServer.listen(0, '127.0.0.1', resolve)
  })
  try {
    const address = fixtureServer.address()
    if (address == null || typeof address === 'string') throw new Error('Missing fixture port')
    const fixtureOrigin = `http://127.0.0.1:${address.port}`
    const imageUrl = `${fixtureOrigin}/fixture.svg`
    const scriptUrl = `${fixtureOrigin}/fixture.js`

    expect((await request.get(imageUrl)).ok()).toBe(true)
    expect((await request.get(scriptUrl)).ok()).toBe(true)
    const controlRequests = [...requests]

    const shell = await page.goto('/guides/how-to-get-bitcoin/exchanges/1')
    expect(deployedPolicy).toBeTruthy()
    expect(shell?.headers()['content-security-policy']).toBe(deployedPolicy)
    const guideImage = page.getByRole('img', { name: 'Comparing crypto exchanges on a laptop' })
    await expect.poll(() =>
      guideImage.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
    ).toBe(true)

    const deniedResources = await page.evaluate(async ({ imageUrl, scriptUrl }) => {
      const body = document.body
      const image = new Image()
      const script = document.createElement('script')
      const blocked = new Map([
        [imageUrl, 'img-src'],
        [scriptUrl, 'script-src-elem'],
      ])
      const enforcingViolations = new Promise<string[]>((resolve) => {
        const observed: string[] = []
        function record(event: SecurityPolicyViolationEvent) {
          if (event.disposition !== 'enforce') return
          if (blocked.get(event.blockedURI) !== event.effectiveDirective) return
          blocked.delete(event.blockedURI)
          observed.push(event.effectiveDirective)
          if (blocked.size !== 0) return
          document.removeEventListener('securitypolicyviolation', record)
          resolve(observed.sort())
        }
        document.addEventListener('securitypolicyviolation', record)
      })
      const outcomes = [image, script].map((element) => new Promise<string>((resolve) => {
        element.addEventListener('error', () => resolve('blocked'), { once: true })
        element.addEventListener('load', () => resolve('loaded'), { once: true })
      }))
      image.src = imageUrl
      script.src = scriptUrl
      body.append(image, script)
      const loads = await Promise.all(outcomes)
      return { loads, violations: loads.includes('loaded') ? [] : await enforcingViolations }
    }, { imageUrl, scriptUrl })

    expect(deniedResources).toEqual({
      loads: ['blocked', 'blocked'],
      violations: ['img-src', 'script-src-elem'],
    })
    expect(requests).toEqual(controlRequests)
  } finally {
    await new Promise<void>((resolve, reject) => {
      fixtureServer.close((error) => error == null ? resolve() : reject(error))
    })
  }
})
