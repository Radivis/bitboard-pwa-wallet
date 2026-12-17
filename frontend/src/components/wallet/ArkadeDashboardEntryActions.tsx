import { Link } from '@tanstack/react-router'
import { SquareArrowLeftEnter, SquareArrowRightExit } from 'lucide-react'
import { ArkadeBoardingInfomodeContent } from '@/components/arkade/infomode/ArkadeBoardingInfomodeContent'
import { ArkadeOffboardInfomodeContent } from '@/components/arkade/infomode/ArkadeOffboardInfomodeContent'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { DesignButton } from '@/components/design/DesignButton'
import { ARKADE_INFOMODE_IDS } from '@/lib/arkade/arkade-infomode'
import {
  useArkadeAutonomousModeActive,
  useHasPendingBatchIntentKind,
} from '@/hooks/useArkadeQueries'
import { isSignerRotationCooperativeExitBlocked } from '@/lib/arkade/arkade-offboard'
import { useWalletStore } from '@/stores/walletStore'
import { ArkadeRenewVtxosButton } from '@/components/wallet/ArkadeRenewVtxosButton'
import { DashboardAdvancedActionsLink } from '@/components/wallet/DashboardAdvancedActionsLink'
import { DesignCardDescription } from '@/components/design/DesignCard'


function offboardUnavailableReason(params: {
  hasPendingOffboardIntent: boolean
  autonomousModeActive: boolean
}): string {
  if (params.hasPendingOffboardIntent) {
    return 'Offboard is unavailable while a batch intent is waiting for the operator.'
  }
  if (params.autonomousModeActive) {
    return 'Offboard is unavailable in autonomous mode. Use unilateral exit or disable autonomous mode.'
  }
  return 'Offboard is unavailable after signer rotation cutoff. Migrate to a new signer or use unilateral exit.'
}

function useOffboardAvailability() {
  const signerMigrationHint = useWalletStore((state) => state.arkadeSignerMigrationHint)
  const offboardBlockedByRotation =
    isSignerRotationCooperativeExitBlocked(signerMigrationHint)
  const autonomousModeActive = useArkadeAutonomousModeActive()
  const hasPendingOffboardIntent = useHasPendingBatchIntentKind('offboard')
  const unavailable =
    offboardBlockedByRotation || autonomousModeActive || hasPendingOffboardIntent

  return {
    unavailable,
    reason: unavailable
      ? offboardUnavailableReason({
          hasPendingOffboardIntent,
          autonomousModeActive,
        })
      : null,
  }
}

function ArkadeBoardFromOnchainButton() {
  const autonomousModeActive = useArkadeAutonomousModeActive()

  return (
    <InfomodeWrapper
      infoId={ARKADE_INFOMODE_IDS.boardFromOnchain}
      infoComponent={ArkadeBoardingInfomodeContent}
      as="span"
    >
      {autonomousModeActive ? (
        <DesignButton
          type="button"
          appearance="secondary"
          disabled
          data-testid="dashboard-arkade-board-link"
          icon={<SquareArrowLeftEnter aria-hidden />}
        >
          Board
        </DesignButton>
      ) : (
        <DesignButton type="button" appearance="secondary" asChild>
          <Link
            to="/wallet/arkade/board"
            data-testid="dashboard-arkade-board-link"
          >
            <SquareArrowLeftEnter aria-hidden />
            Board
          </Link>
        </DesignButton>
      )}
    </InfomodeWrapper>
  )
}

function ArkadeOffboardButton({ unavailable }: { unavailable: boolean }) {
  return (
    <InfomodeWrapper
      infoId={ARKADE_INFOMODE_IDS.offboard}
      infoComponent={ArkadeOffboardInfomodeContent}
      as="span"
    >
      {unavailable ? (
        <DesignButton
          type="button"
          appearance="secondary"
          disabled
          data-testid="dashboard-arkade-offboard-link"
          icon={<SquareArrowRightExit aria-hidden />}
        >
          Offboard
        </DesignButton>
      ) : (
        <DesignButton type="button" appearance="secondary" asChild>
          <Link
            to="/wallet/arkade/offboard"
            data-testid="dashboard-arkade-offboard-link"
          >
            <SquareArrowRightExit aria-hidden />
            Offboard
          </Link>
        </DesignButton>
      )}
    </InfomodeWrapper>
  )
}

export function ArkadeDashboardEntryActions() {
  const offboard = useOffboardAvailability()

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <ArkadeRenewVtxosButton />
        <ArkadeBoardFromOnchainButton />
        <ArkadeOffboardButton unavailable={offboard.unavailable} />
        <DashboardAdvancedActionsLink section="arkade" />
      </div>
      {offboard.reason != null && (
        <DesignCardDescription
          data-testid="arkade-exit-collab-unavailable"
        >
          {offboard.reason}
        </DesignCardDescription>
      )}
    </div>
  )
}
