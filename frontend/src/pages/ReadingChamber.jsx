import { useEffect, useRef } from 'react'
import { useLang } from '../i18n'
import { useInscriptionReading } from '../reading/useInscriptionReading'
import Workspace from '../reading/Workspace'

// The workspace as a plain page, for browsers that cannot show the 3D temple
// (where it opens out of the stone at the end of the pillared hall).

export default function ReadingChamber({ initialFile, onReturnToTemple }) {
  const { t } = useLang()
  const reading = useInscriptionReading()
  const consumed = useRef(null)

  useEffect(() => {
    if (initialFile && consumed.current !== initialFile) {
      consumed.current = initialFile
      reading.choose(initialFile)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile])

  return (
    <div className="wsp-page wsp-page-bg">
      <Workspace reading={reading} onBack={onReturnToTemple} backLabel={t('Back to the home page', 'முகப்புக்குத் திரும்பு')} />
    </div>
  )
}
