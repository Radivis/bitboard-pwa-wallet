import { useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { DesignSwitch, type DesignSwitchOption } from '@/components/design/DesignSwitch'
import { LabBackupsCard } from '@/components/lab/LabBackupsCard'
import { LabRulesCard } from '@/components/lab/Rules'
import { LabEntitiesCard } from '@/components/lab/LabEntitiesCard'
import { LabResetCard } from '@/components/lab/Reset'
import { useLabIndexPageData } from '@/hooks/useLabIndexPageData'

type LabControlSection = 'entities' | 'rules' | 'data'

const LAB_CONTROL_SECTION_OPTIONS: readonly DesignSwitchOption<LabControlSection>[] = [
  { value: 'entities', label: 'Entities' },
  { value: 'rules', label: 'Rules' },
  { value: 'data', label: 'Data' },
]

export function ControlPage() {
  const labPageData = useLabIndexPageData()
  const [section, setSection] = useState<LabControlSection>('entities')

  return (
    <>
      <PageHeader title="Control" icon={SlidersHorizontal} />

      <DesignSwitch
        aria-label="Control sections"
        value={section}
        onValueChange={setSection}
        options={LAB_CONTROL_SECTION_OPTIONS}
        wrap
      />

      {section === 'entities' ? <LabEntitiesCard /> : null}

      {section === 'rules' ? <LabRulesCard /> : null}

      {section === 'data' ? (
        <>
          <LabBackupsCard />
          <LabResetCard
            onResetClick={() => labPageData.setShowResetConfirm(true)}
            resetting={labPageData.resetting}
            onConfirmReset={labPageData.onConfirmReset}
            showConfirm={labPageData.showResetConfirm}
            onCancelConfirm={() => labPageData.setShowResetConfirm(false)}
          />
        </>
      ) : null}
    </>
  )
}
