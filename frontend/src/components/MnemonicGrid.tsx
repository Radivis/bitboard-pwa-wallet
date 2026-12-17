import { DesignCard } from '@/components/design/DesignCard'

interface MnemonicGridProps {
  words: string[]
  columns?: number
}

export function MnemonicGrid({ words, columns = 3 }: MnemonicGridProps) {
  return (
    <div
      className="grid gap-2"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {words.map((word, index) => (
        <DesignCard
          key={index}
          cornerSize="small"
          className="flex-row items-center gap-2 px-3 py-2"
        >
          <span className="design-type-metadata min-w-6 text-muted-foreground">
            {index + 1}.
          </span>
          <span className="design-type-addresses">{word}</span>
        </DesignCard>
      ))}
    </div>
  )
}
