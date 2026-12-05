import { Link } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useMemo } from 'react'
import { ArkadeIcon } from '@/components/icons/ArkadeIcon'
import { PageHeader } from '@/components/PageHeader'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignCardDescription } from '@/components/design/DesignCard'
import { DesignTag } from '@/components/design/DesignTag'
import { DifferenceCard } from '@/components/design/DifferenceCard'
import {
  useAcceptOperatorConfigMutation,
  useOperatorInfoViewQuery,
  useOperatorTrustStatusQuery,
  useReviewOperatorConfigInAutonomousMutation,
} from '@/hooks/useArkadeQueries'
import { isArkadeActiveForNetworkMode } from '@/lib/arkade/arkade-utils'
import { selectCommittedNetworkMode, useWalletStore } from '@/stores/walletStore'
import type { ArkadeOperatorInfoField } from '@/workers/arkade-api'

const OPERATOR_INFO_PENDING_EXPLANATION =
  'Your Arkade service provider published new operator terms or configuration. Regular sync is paused until you choose how to proceed. You can trust the ASP and accept the new settings, or review the differences in autonomous mode using your last trusted configuration.'

interface OperatorInfoDifference {
  fieldKey: string
  fieldLabel: string
  previousValue: string
  nextValue: string
}

function operatorInfoDifferences(
  acceptedFields: ArkadeOperatorInfoField[],
  pendingFields: ArkadeOperatorInfoField[],
): OperatorInfoDifference[] {
  const acceptedValueByKey = new Map(acceptedFields.map((field) => [field.fieldKey, field.value]))
  return pendingFields.flatMap((pendingField) => {
    const previousValue = acceptedValueByKey.get(pendingField.fieldKey) ?? '—'
    if (previousValue === pendingField.value) return []
    return [
      {
        fieldKey: pendingField.fieldKey,
        fieldLabel: pendingField.fieldLabel,
        previousValue,
        nextValue: pendingField.value,
      },
    ]
  })
}

function OperatorInfoFieldList({
  fields,
  changedFieldKeys,
  testId,
}: {
  fields: ArkadeOperatorInfoField[]
  changedFieldKeys?: ReadonlySet<string>
  testId: string
}) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="design-type-regular w-full text-left" data-testid={testId}>
        <thead className="design-type-regular border-b bg-muted/40 text-[var(--design-text-card-description)]">
          <tr>
            <th className="design-type-emphasis px-3 py-2">Setting</th>
            <th className="design-type-emphasis px-3 py-2">Value</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((field) => {
            const changed = changedFieldKeys?.has(field.fieldKey) === true
            return (
              <tr key={field.fieldKey} className="border-b align-top last:border-b-0">
                <th className="design-type-emphasis px-3 py-2 text-foreground">
                  {field.fieldLabel}
                  {changed ? (
                    <DesignTag interactive={false} className="ml-2">
                      Changed
                    </DesignTag>
                  ) : null}
                </th>
                <td className="design-type-addresses px-3 py-2 break-all">{field.value}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function OperatorInfoBackLink() {
  return (
    <DesignButton type="button" appearance="secondary" asChild>
      <Link to="/wallet/management">Back to management</Link>
    </DesignButton>
  )
}

function OperatorInfoPendingActions({
  reviewingInAutonomous,
  trustStatusKnown,
}: {
  reviewingInAutonomous: boolean
  trustStatusKnown: boolean
}) {
  const reviewMutation = useReviewOperatorConfigInAutonomousMutation()
  const acceptMutation = useAcceptOperatorConfigMutation()
  const pending = reviewMutation.isPending || acceptMutation.isPending

  return (
    <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <DesignButton
        type="button"
        appearance="secondary"
        disabled={pending}
        onClick={() => acceptMutation.mutate()}
        icon={
          acceptMutation.isPending ? <Loader2 className="animate-spin" aria-hidden /> : undefined
        }
      >
        Trust Arkade operator and accept changes
      </DesignButton>
      <DesignButton
        type="button"
        autoFocus={trustStatusKnown && !reviewingInAutonomous}
        disabled={pending}
        onClick={() => reviewMutation.mutate()}
        icon={
          reviewMutation.isPending ? <Loader2 className="animate-spin" aria-hidden /> : undefined
        }
      >
        Review changes safely in autonomous mode
      </DesignButton>
    </div>
  )
}

function OperatorInfoPendingComparison({
  acceptedFields,
  pendingFields,
  isLoading,
  reviewingInAutonomous,
  trustStatusKnown,
}: {
  acceptedFields: ArkadeOperatorInfoField[]
  pendingFields: ArkadeOperatorInfoField[] | undefined
  isLoading: boolean
  reviewingInAutonomous: boolean
  trustStatusKnown: boolean
}) {
  const differences = useMemo(
    () => (pendingFields == null ? [] : operatorInfoDifferences(acceptedFields, pendingFields)),
    [acceptedFields, pendingFields],
  )
  const changedFieldKeys = useMemo(
    () => new Set(differences.map((difference) => difference.fieldKey)),
    [differences],
  )

  return (
    <>
      <p className="design-type-regular">{OPERATOR_INFO_PENDING_EXPLANATION}</p>
      <OperatorInfoPendingActions
        reviewingInAutonomous={reviewingInAutonomous}
        trustStatusKnown={trustStatusKnown}
      />
      {isLoading ? (
        <DesignCardDescription className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading operator info…
        </DesignCardDescription>
      ) : (
        <>
          <section className="space-y-3">
            <h3 className="design-type-emphasis">Operator info differences</h3>
            {differences.length === 0 ? (
              <DesignCardDescription>
                No field-level differences were detected between the accepted and pending operator
                configuration.
              </DesignCardDescription>
            ) : (
              differences.map((difference) => (
                <DifferenceCard
                  key={difference.fieldKey}
                  data-testid={`arkade-operator-info-difference-${difference.fieldKey}`}
                  title={difference.fieldLabel}
                  previousValue={difference.previousValue}
                  nextValue={difference.nextValue}
                />
              ))
            )}
          </section>
          <section className="space-y-2">
            <h3 className="design-type-emphasis">Incoming operator info</h3>
            {pendingFields == null ? (
              <DesignCardDescription>Incoming operator info is not available.</DesignCardDescription>
            ) : (
              <OperatorInfoFieldList
                fields={pendingFields}
                changedFieldKeys={changedFieldKeys}
                testId="arkade-operator-info-incoming"
              />
            )}
          </section>
          <section className="space-y-2">
            <h3 className="design-type-emphasis">Previous operator info</h3>
            <OperatorInfoFieldList
              fields={acceptedFields}
              changedFieldKeys={changedFieldKeys}
              testId="arkade-operator-info-previous"
            />
          </section>
        </>
      )}
    </>
  )
}

function OperatorInfoCachedView({
  acceptedFields,
  isLoading,
}: {
  acceptedFields: ArkadeOperatorInfoField[]
  isLoading: boolean
}) {
  if (isLoading) {
    return (
      <DesignCardDescription className="flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        Loading operator info…
      </DesignCardDescription>
    )
  }
  if (acceptedFields.length === 0) {
    return <DesignCardDescription>No operator info is cached yet.</DesignCardDescription>
  }
  return (
    <OperatorInfoFieldList fields={acceptedFields} testId="arkade-operator-info-accepted" />
  )
}

export function ArkadeOperatorInfoPage() {
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const trustStatusQuery = useOperatorTrustStatusQuery()
  const infoQuery = useOperatorInfoViewQuery()
  const acceptedFields = infoQuery.data?.acceptedFields ?? []
  const pendingFields = infoQuery.data?.pendingFields
  const trustPending =
    trustStatusQuery.data?.operatorTrustPending === true || pendingFields != null
  const reviewingInAutonomous = trustStatusQuery.data?.reviewingInAutonomous === true

  if (!isArkadeActiveForNetworkMode(networkMode)) {
    return (
      <div className="space-y-4">
        <PageHeader title="Operator info" icon={ArkadeIcon} />
        <DesignCardDescription>Arkade is not enabled for this network.</DesignCardDescription>
        <OperatorInfoBackLink />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Operator info" icon={ArkadeIcon} />
      {trustPending ? (
        <OperatorInfoPendingComparison
          acceptedFields={acceptedFields}
          pendingFields={pendingFields}
          isLoading={infoQuery.isPending && infoQuery.data == null}
          reviewingInAutonomous={reviewingInAutonomous}
          trustStatusKnown={trustStatusQuery.data != null}
        />
      ) : (
        <OperatorInfoCachedView
          acceptedFields={acceptedFields}
          isLoading={infoQuery.isPending && infoQuery.data == null}
        />
      )}
      <OperatorInfoBackLink />
    </div>
  )
}
