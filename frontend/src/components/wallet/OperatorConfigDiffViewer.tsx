import type { ArkadeOperatorConfigDiffEntry } from '@/workers/arkade-api'
import { DesignCardDescription } from '@/components/design/DesignCard'


interface OperatorConfigDiffViewerProps {
  entries: ArkadeOperatorConfigDiffEntry[]
}

export function OperatorConfigDiffViewer({ entries }: OperatorConfigDiffViewerProps) {
  if (entries.length === 0) {
    return (
      <DesignCardDescription>
        No field-level differences were detected between the accepted and pending operator
        configuration.
      </DesignCardDescription>
    )
  }

  return (
    <div className="overflow-x-auto rounded-md border">
      <table
        className="design-type-regular w-full text-left"
        data-testid="arkade-operator-config-diff-table"
      >
        <thead className="design-type-regular border-b bg-muted/40 text-[var(--design-text-card-description)]">
          <tr>
            <th className="design-type-emphasis px-3 py-2">Setting</th>
            <th className="design-type-emphasis px-3 py-2">Current (trusted)</th>
            <th className="design-type-emphasis px-3 py-2">Proposed (ASP)</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.fieldKey} className="border-b last:border-b-0 align-top">
              <th className="design-type-emphasis px-3 py-2 text-foreground">{entry.fieldLabel}</th>
              <td className="design-type-addresses px-3 py-2 break-all">{entry.acceptedValue}</td>
              <td className="design-type-addresses px-3 py-2 break-all">{entry.pendingValue}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
