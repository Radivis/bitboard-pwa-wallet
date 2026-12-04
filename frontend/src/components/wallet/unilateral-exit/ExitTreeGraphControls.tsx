import { Panel, useReactFlow, useStore } from '@xyflow/react'
import { Maximize, Minus, Plus } from 'lucide-react'
import { DesignButton } from '@/components/design/DesignButton'

const exitTreeGraphControlButtonClassName = 'h-12 w-12 px-0'

/** Zoom and fit-view controls for an exit graph. Tertiary icon buttons, 8px apart. */
export function ExitTreeGraphControls() {
  const { zoomIn, zoomOut, fitView } = useReactFlow()
  const zoomInDisabled = useStore((state) => state.transform[2] >= state.maxZoom)
  const zoomOutDisabled = useStore((state) => state.transform[2] <= state.minZoom)

  return (
    <Panel
      position="bottom-left"
      className="nopan flex flex-col gap-2"
      aria-label="Control Panel"
      data-testid="exit-tree-graph-controls"
    >
      <DesignButton
        appearance="tertiary"
        className={exitTreeGraphControlButtonClassName}
        aria-label="Zoom In"
        title="Zoom In"
        disabled={zoomInDisabled}
        onClick={() => {
          void zoomIn()
        }}
        icon={<Plus aria-hidden />}
      />
      <DesignButton
        appearance="tertiary"
        className={exitTreeGraphControlButtonClassName}
        aria-label="Zoom Out"
        title="Zoom Out"
        disabled={zoomOutDisabled}
        onClick={() => {
          void zoomOut()
        }}
        icon={<Minus aria-hidden />}
      />
      <DesignButton
        appearance="tertiary"
        className={exitTreeGraphControlButtonClassName}
        aria-label="Fit View"
        title="Fit View"
        onClick={() => {
          void fitView()
        }}
        icon={<Maximize aria-hidden />}
      />
    </Panel>
  )
}
