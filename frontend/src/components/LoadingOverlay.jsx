import { useLang } from '../i18n'

export default function LoadingOverlay({ refetching = false }) {
  const { t } = useLang()
  return (
    <div className="loading-backdrop">
      <div className="loading-box" role="status">
        <span className="spinner" aria-hidden="true" />
        <div>
          <strong>{refetching ? t('Analysing again…', 'மீண்டும் படிக்கிறது…') : t('Analysing the inscription…', 'கல்வெட்டைப் படிக்கிறது…')}</strong>
          <div className="muted small">{t('Large images can take a few minutes.', 'பெரிய படங்களுக்குச் சில நிமிடங்கள் ஆகலாம்.')}</div>
        </div>
      </div>
    </div>
  )
}
