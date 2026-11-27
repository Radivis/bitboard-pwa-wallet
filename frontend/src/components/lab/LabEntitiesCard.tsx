import { useEffect, useState } from 'react'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignDestructiveButton } from '@/components/design/DesignDestructiveButton'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { CardGrid, cardGridCellClassName } from '@/components/lab/CardGrid'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { DesignInput } from '@/components/design/DesignInput'
import { DesignTag } from '@/components/design/DesignTag'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { CardPagination } from '@/components/CardPagination'
import { LabAddressTypeBadge } from '@/components/lab/LabAddressTypeBadge'
import { ConfirmationDialog } from '@/components/ConfirmationDialog'
import { CrossedLucideIcon } from '@/components/CrossedLucideIcon'
import { BitcoinAmountDisplay } from '@/components/BitcoinAmountDisplay'
import {
  LAB_ENTITY_NAME_MAX_LENGTH,
  validateLabEntityRenameName,
} from '@/lib/lab/lab-owner'
import { LAB_ENTITIES_PAGE_SIZE, type LabEntitiesPageRow } from '@/lib/lab/lab-paginated-queries'
import { useFeatureStore } from '@/stores/featureStore'
import {
  AddressType,
  selectCommittedAddressType,
  useWalletStore,
} from '@/stores/walletStore'
import { useLabChainStateQuery } from '@/hooks/useLabChainStateQuery'
import { useLabEntitiesPage } from '@/hooks/useLabPaginatedQueries'
import {
  useLabCreateLabEntityMutation,
  useLabDeleteLabEntityMutation,
  useLabRenameLabEntityMutation,
  useLabSetEntityDeadMutation,
} from '@/hooks/useLabMutations'
import { toast } from 'sonner'
import { Skull, FlaskConical, Drama, Trash2, UserRound } from 'lucide-react'

/**
 * `p-0` + near-full-size glyphs. Default: 48×48 / 44px icons (touch-friendly).
 * `lg:` ~⅓ smaller — 32×32 / 28px — so the row does not feel oversized on wide viewports.
 */
const labEntityActionButtonClassName = 'size-12 p-0 lg:size-8'
/** Matches button inset at each breakpoint (`size-11` / `size-7`). */
const labEntityActionIconClassName = 'size-11 lg:size-7'

export function LabEntitiesCard() {
  const labNetworkEnabled = useWalletStore((walletState) => walletState.networkMode === 'lab')
  const isSegwitAddressesEnabled = useFeatureStore((featureState) => featureState.isSegwitAddressesEnabled)
  const committedAddressType = useWalletStore(selectCommittedAddressType)
  const [pageIndex, setPageIndex] = useState(0)
  const [newEntityName, setNewEntityName] = useState('')
  const [renamingId, setRenamingId] = useState<number | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [deleteId, setDeleteId] = useState<number | null>(null)
  /** Taproot vs SegWit for the next create — defaults to Settings / committed wallet address type. */
  const [newEntityUseTaproot, setNewEntityUseTaproot] = useState(
    () =>
      selectCommittedAddressType(useWalletStore.getState()) ===
      AddressType.Taproot,
  )

  useEffect(() => {
    setNewEntityUseTaproot(committedAddressType === AddressType.Taproot)
  }, [committedAddressType])

  const { data: labState } = useLabChainStateQuery()
  const entitiesForValidation =
    labState?.entities?.map((entity) => ({
      labEntityId: entity.labEntityId,
      entityName: entity.entityName,
    })) ?? []

  const { data: entitiesPage, isLoading, isError, refetch } = useLabEntitiesPage(pageIndex, {
    enabled: labNetworkEnabled,
  })
  const rows = entitiesPage?.rows ?? []
  const totalCount = entitiesPage?.totalCount ?? 0

  const createMutation = useLabCreateLabEntityMutation()
  const renameMutation = useLabRenameLabEntityMutation()
  const deleteMutation = useLabDeleteLabEntityMutation()
  const setDeadMutation = useLabSetEntityDeadMutation()

  useEffect(() => {
    const maxPage = Math.max(0, Math.ceil(totalCount / LAB_ENTITIES_PAGE_SIZE) - 1)
    if (pageIndex > maxPage) setPageIndex(maxPage)
  }, [pageIndex, totalCount])

  const busy =
    createMutation.isPending ||
    renameMutation.isPending ||
    deleteMutation.isPending ||
    setDeadMutation.isPending

  const onCreate = () => {
    const trimmed = newEntityName.trim()
    const labAddressType = newEntityUseTaproot
      ? AddressType.Taproot
      : AddressType.SegWit
    if (trimmed.length > 0) {
      const validationResult = validateLabEntityRenameName(trimmed, entitiesForValidation, -1)
      if (!validationResult.ok) {
        toast.error(validationResult.error)
        return
      }
    }
    void createMutation.mutateAsync(
      trimmed.length > 0
        ? { ownerName: trimmed, labAddressType }
        : { labAddressType },
      {
        onSuccess: () => {
          setNewEntityName('')
          setNewEntityUseTaproot(
            selectCommittedAddressType(useWalletStore.getState()) ===
              AddressType.Taproot,
          )
          void refetch()
        },
      },
    )
  }

  const beginRename = (labEntityId: number, entityName: string | null) => {
    setRenamingId(labEntityId)
    setRenameDraft(entityName ?? '')
  }

  const cancelRename = () => {
    setRenamingId(null)
    setRenameDraft('')
  }

  const saveRename = () => {
    if (renamingId == null) return
    const trimmed = renameDraft.trim()
    const validationResult = validateLabEntityRenameName(trimmed, entitiesForValidation, renamingId)
    if (!validationResult.ok) {
      toast.error(validationResult.error)
      return
    }
    void renameMutation.mutateAsync(
      { labEntityId: renamingId, newName: trimmed },
      {
        onSuccess: () => {
          cancelRename()
          void refetch()
        },
      },
    )
  }

  const confirmDelete = () => {
    if (deleteId == null) return
    void deleteMutation.mutateAsync(deleteId, {
      onSuccess: () => {
        setDeleteId(null)
        void refetch()
      },
      onError: () => {
        setDeleteId(null)
      },
    })
  }

  const rowPendingDelete =
    deleteId != null
      ? rows.find((entityRow) => entityRow.labEntityId === deleteId)
      : undefined

  function entityLifeButton(row: LabEntitiesPageRow) {
    if (row.isDead) {
      return (
        <DesignButton
          type="button"
          appearance="secondary"
          className={labEntityActionButtonClassName}
          onClick={() =>
            void setDeadMutation.mutateAsync(
              {
                labEntityId: row.labEntityId,
                dead: false,
                labEntityDisplayName: row.displayName,
              },
              { onSuccess: () => void refetch() },
            )
          }
          disabled={busy}
          aria-label={`Revive ${row.displayName}`}
          icon={
            <CrossedLucideIcon icon={Skull} sizeClassName={labEntityActionIconClassName} />
          }
        />
      )
    }
    if (row.hasTransactions) {
      return (
        <DesignButton
          type="button"
          appearance="secondary"
          className={labEntityActionButtonClassName}
          onClick={() =>
            void setDeadMutation.mutateAsync(
              {
                labEntityId: row.labEntityId,
                dead: true,
                labEntityDisplayName: row.displayName,
              },
              { onSuccess: () => void refetch() },
            )
          }
          disabled={busy}
          aria-label={`Mark ${row.displayName} as dead`}
          icon={<Skull className={labEntityActionIconClassName} />}
        />
      )
    }
    return (
      <DesignDestructiveButton
        type="button"
        className={labEntityActionButtonClassName}
        onClick={() => setDeleteId(row.labEntityId)}
        disabled={busy}
        aria-label={`Delete ${row.displayName}`}
        icon={<Trash2 className={labEntityActionIconClassName} />}
      />
    )
  }

  return (
    <>
      <InfomodeWrapper
        infoId="lab-entities-card"
        infoTitle="Lab entities"
        infoText="Simulated participants with their own descriptor wallets in the lab database. Create named or anonymous entities, rename them without rewriting the transaction graph, mark them as dead to exclude them from random transactions, or delete them when they have no activity."
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1.5">
          <DesignCardTitle>
            <FlaskConical className="h-5 w-5" />
            Lab Entities
          </DesignCardTitle>
          <DesignCardDescription className="flex max-w-prose flex-col gap-1.5">
            <p>
              Simulator participants — optional name, same rules as mining’s lab-entity branch
            </p>
            {isSegwitAddressesEnabled ? (
              <p>
                Lab entities use simple wallets (one address type per entity). The Bitcoin Codex uses
                advanced wallets that support multiple address types.
              </p>
            ) : null}
          </DesignCardDescription>
        </div>
        <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:gap-3">
                <div className="space-y-2 flex-1 min-w-0">
                  <Label htmlFor="new-lab-entity-name">Name (optional)</Label>
                  <DesignInput
                    id="new-lab-entity-name"
                    type="text"
                    leadingIcon={UserRound}
                    placeholder="Alice"
                    value={newEntityName}
                    onChange={(e) => setNewEntityName(e.target.value)}
                    disabled={!labNetworkEnabled || busy}
                    className="max-w-md"
                    maxLength={LAB_ENTITY_NAME_MAX_LENGTH}
                  />
                </div>
                <DesignButton
                  type="button"
                  onClick={onCreate}
                  disabled={!labNetworkEnabled || busy}
                >
                  {createMutation.isPending ? 'Creating…' : 'Create lab entity'}
                </DesignButton>
              </div>
              {isSegwitAddressesEnabled ? (
                <div className="flex flex-col gap-2 max-w-md">
                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <Label htmlFor="new-lab-entity-address-type" className="design-type-regular">
                        Address type
                      </Label>
                      <p className="design-type-regular text-muted-foreground">
                        {newEntityUseTaproot ? 'Taproot (BIP86)' : 'SegWit (BIP84)'} — matches Settings until
                        you change this switch.
                      </p>
                    </div>
                    <Switch
                      id="new-lab-entity-address-type"
                      checked={newEntityUseTaproot}
                      onCheckedChange={setNewEntityUseTaproot}
                      disabled={!labNetworkEnabled || busy}
                      aria-label="Use Taproot address type (BIP86); off for SegWit (BIP84)"
                    />
                  </div>
                </div>
              ) : null}
            </div>

            {!labNetworkEnabled ? (
              <p className="design-type-regular text-muted-foreground">Switch to Labnet to manage entities.</p>
            ) : isLoading && totalCount === 0 ? (
              <p className="design-type-regular text-muted-foreground py-2">Loading entities…</p>
            ) : isError ? (
              <p className="design-type-regular text-destructive py-2">Could not load lab entities.</p>
            ) : totalCount === 0 ? (
              <p className="design-type-regular text-muted-foreground py-2">No lab entities yet.</p>
            ) : (
              <CardPagination
                pageSize={LAB_ENTITIES_PAGE_SIZE}
                totalCount={totalCount}
                pageIndex={pageIndex}
                onPageChange={setPageIndex}
                ariaLabel="Lab entities page"
                controlsPlacement="top"
              >
                <CardGrid surface="page">
                  {rows.map((row) => (
                    <div key={row.labEntityId} className={cardGridCellClassName}>
                      <DesignCard className="h-full w-full">
                        <DesignCardHeader className="gap-2 pb-3 pt-4">
                          {renamingId === row.labEntityId ? (
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-3">
                              <DesignInput
                                leadingIcon={UserRound}
                                value={renameDraft}
                                onChange={(event) => setRenameDraft(event.target.value)}
                                disabled={busy}
                                className="w-full min-w-0 sm:max-w-md"
                                aria-label="New name"
                                maxLength={LAB_ENTITY_NAME_MAX_LENGTH}
                              />
                              <div className="flex shrink-0 gap-2">
                                <DesignButton type="button" onClick={saveRename} disabled={busy}>
                                  Save
                                </DesignButton>
                                <DesignButton
                                  type="button"
                                  appearance="secondary"
                                  onClick={cancelRename}
                                  disabled={busy}
                                >
                                  Cancel
                                </DesignButton>
                              </div>
                            </div>
                          ) : (
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <span className="design-type-emphasis min-w-0 break-words">
                                {row.displayName}
                              </span>
                              <DesignButton
                                type="button"
                                appearance="secondary"
                                className={labEntityActionButtonClassName}
                                onClick={() => beginRename(row.labEntityId, row.entityName)}
                                disabled={busy}
                                aria-label={`Rename ${row.displayName}`}
                                icon={<Drama className={labEntityActionIconClassName} />}
                              />
                              <LabAddressTypeBadge addressType={row.addressType} />
                              {row.isDead ? (
                                <DesignTag interactive={false} icon={<Skull aria-hidden />}>
                                  Dead
                                </DesignTag>
                              ) : null}
                            </div>
                          )}
                        </DesignCardHeader>
                        <DesignCardContent className="flex-row items-center justify-between gap-3 py-3">
                          <div className="design-type-emphasis min-w-0">
                            <BitcoinAmountDisplay amountSats={row.balanceSats} size="md" />
                          </div>
                          {entityLifeButton(row)}
                        </DesignCardContent>
                      </DesignCard>
                    </div>
                  ))}
                </CardGrid>
              </CardPagination>
            )}
        </div>
      </InfomodeWrapper>

      <ConfirmationDialog
        open={deleteId != null}
        title="Delete lab entity?"
        message={
          rowPendingDelete
            ? `Permanently remove “${rowPendingDelete.displayName}” and its lab wallet data? This cannot be undone.`
            : 'Permanently remove this lab entity? This cannot be undone.'
        }
        confirmText="Delete"
        cancelText="Cancel"
        variant="destructive"
        onConfirm={confirmDelete}
        onCancel={() => setDeleteId(null)}
      />
    </>
  )
}
