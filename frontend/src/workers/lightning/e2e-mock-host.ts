/**
 * Page-side NWC mock calls. The lightning worker uses this when the stored
 * connection string is the dev-only mock URI. Playwright still drives
 * `window.__E2E_NWC__` on the page.
 */
export type E2eNwcMockCall =
  | { method: 'getBalance' }
  | { method: 'listPayments' }
  | {
      method: 'createInvoice'
      amountSats?: number
      memo?: string
      expiry?: number
    }
  | { method: 'payInvoice' }
  | { method: 'testConnection' }
  | { method: 'getChainTipBlockHeight' }

export interface LightningE2eNwcMockHost {
  run(call: E2eNwcMockCall): Promise<unknown>
}
