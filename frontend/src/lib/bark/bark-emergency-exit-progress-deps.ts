import type { BarkEmergencyExitScope } from '@/lib/bark/bark-emergency-exit-funding-status'
import {
  BarkSessionGoneError,
  isBarkCpfpUnfundableError,
  progressBarkEmergencyExits,
  type BarkEmergencyExitProgressOutcome,
  type ProgressBarkEmergencyExitDeps,
} from '@/lib/bark/perform-bark-emergency-exit'
import { useBarkEmergencyExitFundingStore } from '@/stores/barkEmergencyExitFundingStore'
import { getBarkWorkerIfExists } from '@/workers/bark-factory'
import { getCryptoWorker } from '@/workers/crypto-factory'

function requireExistingBarkWorker() {
  const worker = getBarkWorkerIfExists()
  if (worker == null) {
    throw new BarkSessionGoneError()
  }
  return worker
}

export function barkEmergencyExitProgressDeps(): ProgressBarkEmergencyExitDeps {
  return {
    progress: async () => {
      const worker = getBarkWorkerIfExists()
      if (worker == null) return { requests: [] }
      return worker.progressEmergencyExits()
    },
    signChild: (request, feeRateSatPerVb) => {
      requireExistingBarkWorker()
      return getCryptoWorker().signP2aCpfpChild({
        parentTxHex: request.parentTxHex,
        effectiveFeeRateSatPerVb: feeRateSatPerVb,
      })
    },
    provideChild: (parentTxid, childTxHex) =>
      requireExistingBarkWorker().provideEmergencyExitCpfp(parentTxid, childTxHex),
    rememberUnconfirmedChild: (childTxHex) => {
      requireExistingBarkWorker()
      return getCryptoWorker().applyUnconfirmedFundingTx(
        childTxHex,
        Math.floor(Date.now() / 1000),
      )
    },
    onchainTotalSats: async () => {
      requireExistingBarkWorker()
      return (await getCryptoWorker().getBalance()).totalSats
    },
  }
}

/**
 * The one entry point for every progress trigger. Records whether exits are still
 * waiting for confirmed funds for `scope`; a null scope records nothing.
 */
export async function runBarkEmergencyExitProgress(
  scope: BarkEmergencyExitScope | null,
  feeRateSatPerVb: number,
): Promise<BarkEmergencyExitProgressOutcome> {
  const fundingStore = useBarkEmergencyExitFundingStore.getState()
  let outcome: BarkEmergencyExitProgressOutcome
  try {
    outcome = await progressBarkEmergencyExits(barkEmergencyExitProgressDeps(), feeRateSatPerVb)
  } catch (err) {
    if (isBarkCpfpUnfundableError(err)) {
      fundingStore.clearFundingStatus()
      if (scope != null) fundingStore.recordUnfundedParents(scope, err.unfundedParentTxids)
    }
    throw err
  }
  if (scope != null) fundingStore.recordProgressOutcome(scope, outcome)
  return outcome
}
