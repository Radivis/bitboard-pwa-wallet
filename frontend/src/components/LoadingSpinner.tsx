import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/shared/utils'
import { DesignCardDescription } from '@/components/design/DesignCard'


interface LoadingSpinnerProps {
  text?: string
  className?: string
}

export function LoadingSpinner({ text, className }: LoadingSpinnerProps) {
  return (
    <div className={cn('flex flex-col items-center gap-2', className)}>
      <Loader2 className="h-6 w-6 animate-spin text-[var(--design-accent-primary)]" />
      {text && <DesignCardDescription>{text}</DesignCardDescription>}
    </div>
  )
}
