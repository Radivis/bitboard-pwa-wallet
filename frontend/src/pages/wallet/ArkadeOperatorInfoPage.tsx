import { Link } from '@tanstack/react-router'
import { ArrowLeft, BadgeCheck, Loader2 } from 'lucide-react'
import { useMemo } from 'react'
import { ArkadeIcon } from '@/components/icons/ArkadeIcon'
import { PageHeader } from '@/components/PageHeader'
import { DesignButton } from '@/components/design/DesignButton'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { DesignTag } from '@/components/design/DesignTag'
import { DifferenceCard } from '@/components/design/DifferenceCard'
import {
  useAcceptOperatorConfigMutation,
  useOperatorInfoViewQuery,
  useOperatorTrustStatusQuery,
} from '@/hooks/useArkadeQueries'
import { isArkadeActiveForNetworkMode } from '@/lib/arkade/arkade-utils'
import { selectCommittedNetworkMode, useWalletStore } from '@/stores/walletStore'
import type { ArkadeOperatorInfoField } from '@/workers/arkade-api'

const OPERATOR_INFO_PENDING_EXPLANATION =
  'Autonomous mode is on, using your last trusted operator settings. Regular sync stays paused until you trust the Arkade operator and accept the new configuration. You can leave this page and come back while the review stays pending.'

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
    <div className="overflow-x-auto">
      <table className="design-type-regular w-full text-left" data-testid={testId}>
        <thead className="design-type-regular text-[var(--design-text-card-description)]">
          <tr>
            <th className="design-type-emphasis px-3 py-2">Setting</th>
            <th className="design-type-emphasis px-3 py-2">Value</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((field) => {
            const changed = changedFieldKeys?.has(field.fieldKey) === true
            return (
              <tr key={field.fieldKey} className="align-top">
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

function OperatorInfoVersionCard({
  title,
  fields,
  changedFieldKeys,
  testId,
  emptyMessage,
  surface = 'default',
}: {
  title: string
  fields: ArkadeOperatorInfoField[] | undefined
  changedFieldKeys?: ReadonlySet<string>
  testId: string
  emptyMessage: string
  surface?: 'default' | 'info'
}) {
  return (
    <DesignCard
      className={surface === 'info' ? 'bg-[var(--design-status-info-surface)]' : undefined}
    >
      <DesignCardHeader>
        <DesignCardTitle>
          <h3 className="design-type-emphasis">{title}</h3>
        </DesignCardTitle>
      </DesignCardHeader>
      <DesignCardContent>
        {fields == null ? (
          <DesignCardDescription>{emptyMessage}</DesignCardDescription>
        ) : (
          <OperatorInfoFieldList
            fields={fields}
            changedFieldKeys={changedFieldKeys}
            testId={testId}
          />
        )}
      </DesignCardContent>
    </DesignCard>
  )
}

function OperatorInfoPageActions({
  trustPending,
  acceptPending,
  onAccept,
}: {
  trustPending: boolean
  acceptPending: boolean
  onAccept: () => void
}) {
  return (
    <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <DesignButton type="button" appearance="secondary" asChild>
        <Link to="/wallet/management">
          {trustPending ? <ArrowLeft aria-hidden /> : null}
          {trustPending ? 'Leave changes pending and return to management' : 'Back to management'}
        </Link>
      </DesignButton>
      {trustPending ? (
        <DesignButton
          type="button"
          disabled={acceptPending}
          onClick={onAccept}
          icon={
            acceptPending ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <BadgeCheck aria-hidden />
            )
          }
        >
          Trust Arkade operator and accept changes
        </DesignButton>
      ) : null}
    </div>
  )
}

function OperatorInfoPendingComparison({
  acceptedFields,
  pendingFields,
  isLoading,
}: {
  acceptedFields: ArkadeOperatorInfoField[]
  pendingFields: ArkadeOperatorInfoField[] | undefined
  isLoading: boolean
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
          <OperatorInfoVersionCard
            title="Incoming operator info"
            fields={pendingFields}
            changedFieldKeys={changedFieldKeys}
            testId="arkade-operator-info-incoming"
            emptyMessage="Incoming operator info is not available."
            surface="info"
          />
          <OperatorInfoVersionCard
            title="Previous operator info"
            fields={acceptedFields}
            changedFieldKeys={changedFieldKeys}
            testId="arkade-operator-info-previous"
            emptyMessage="Previous operator info is not available."
          />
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
    <DesignCard>
      <DesignCardContent>
        <OperatorInfoFieldList fields={acceptedFields} testId="arkade-operator-info-accepted" />
      </DesignCardContent>
    </DesignCard>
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
  const acceptMutation = useAcceptOperatorConfigMutation()
  const acceptChanges = () => acceptMutation.mutate()

  if (!isArkadeActiveForNetworkMode(networkMode)) {
    return (
      <div className="space-y-4">
        <PageHeader title="Operator info" icon={ArkadeIcon} />
        <DesignCardDescription>Arkade is not enabled for this network.</DesignCardDescription>
        <OperatorInfoPageActions trustPending={false} acceptPending={false} onAccept={() => {}} />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Operator info" icon={ArkadeIcon} />
      {trustPending ? (
        <p className="design-type-regular">{OPERATOR_INFO_PENDING_EXPLANATION}</p>
      ) : null}
      <OperatorInfoPageActions
        trustPending={trustPending}
        acceptPending={acceptMutation.isPending}
        onAccept={acceptChanges}
      />
      {trustPending ? (
        <OperatorInfoPendingComparison
          acceptedFields={acceptedFields}
          pendingFields={pendingFields}
          isLoading={infoQuery.isPending && infoQuery.data == null}
        />
      ) : (
        <OperatorInfoCachedView
          acceptedFields={acceptedFields}
          isLoading={infoQuery.isPending && infoQuery.data == null}
        />
      )}
      <OperatorInfoPageActions
        trustPending={trustPending}
        acceptPending={acceptMutation.isPending}
        onAccept={acceptChanges}
      />
    </div>
  )
}
