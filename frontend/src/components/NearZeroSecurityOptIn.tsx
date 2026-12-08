import { AlertTriangle } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { DesignDestructiveButton } from '@/components/design/DesignDestructiveButton'
import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { generateAndPersistNearZeroSession } from '@/db/near-zero-security'
import { errorMessage } from '@/lib/shared/utils'
import { DesignCardDescription } from '@/components/design/DesignCard'


interface NearZeroSecurityOptInProps {
  /** Called after the near-zero secrets session has been started successfully. */
  onSessionStarted?: () => void
}

/**
 * First-run optional path: "quick start" with cryptographically weak storage.
 */
export function NearZeroSecurityOptIn({ onSessionStarted }: NearZeroSecurityOptInProps) {
  const mutation = useMutation({
    mutationFn: async () => {
      await ensureSchemaAndDataMigrated()
      await generateAndPersistNearZeroSession(getDatabase())
    },
    onSuccess: () => {
      onSessionStarted?.()
    },
    onError: (err) => {
      toast.error(
        errorMessage(err) || 'Could not enable near-zero security mode. Try again.',
      )
    },
  })

  return (
    <div className="space-y-3 border-t border-border pt-4">
      <DesignCardDescription className="text-center">or</DesignCardDescription>
      <div
        role="region"
        aria-label="Near-zero security mode"
        className="design-type-regular rounded-lg border-2 border-red-700 bg-red-50 p-4 text-red-950 shadow-sm dark:border-red-600 dark:bg-red-950/50 dark:text-red-50"
      >
        <div className="flex gap-3">
          <AlertTriangle
            className="mt-0.5 h-6 w-6 shrink-0 text-red-700 dark:text-red-400"
            aria-hidden
          />
          <div className="min-w-0 space-y-2">
            <p className="design-type-emphasis">Near-zero security mode</p>
            <p className="design-type-regular">
              Bitcoin Codex will generate a random secret and store it in this browser&apos;s database
              wrapped with a <span className="design-type-emphasis">fixed passphrase that is published in the
              source code</span>. Anyone who can read your stored data can decrypt your wallets—this
              is only slightly better than plaintext. Use this only to try the app; set a real
              password as soon as you can.
            </p>
            <DesignDestructiveButton
              type="button"
              className="mt-1 w-full"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending ? 'Enabling…' : 'Use near-zero security mode'}
            </DesignDestructiveButton>
          </div>
        </div>
      </div>
    </div>
  )
}
