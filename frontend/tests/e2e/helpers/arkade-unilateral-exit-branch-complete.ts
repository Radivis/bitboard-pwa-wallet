import { type Page } from '@playwright/test'

/**
 * Branch-complete releases the broadcast job to idle, so step-progress unmounts.
 * The leftover-children banner is the status that stays after release and drops
 * once a reorg returns the host to 0-conf. The success toast stays in the
 * notification region after that, so it is not a completion signal.
 */
export async function isUnilateralExitBranchCompleteInPage(page: Page): Promise<boolean> {
  if (await page.getByTestId('unilateral-exit-branch-complete').isVisible()) {
    return true
  }
  return page
    .getByTestId('unilateral-exit-step-progress')
    .getByText(/branch complete/i)
    .isVisible()
}
