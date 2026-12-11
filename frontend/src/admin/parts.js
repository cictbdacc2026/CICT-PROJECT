// Everything only administrators open, in one file that is fetched on its own
// (App.jsx loads it lazily): readers never download it. Its styles come with
// it; the administrators' header bar is in admin-shell.css, which is always there.
export { AdminPage } from '../components/admin/AdminKit'
export { default as UploadZone } from '../components/UploadZone'
export { default as InscriptionCanvas } from '../components/InscriptionCanvas'
export { default as OriginalImageViewer } from '../components/OriginalImageViewer'
export { default as RegionSelector } from '../components/RegionSelector'
export { default as TranslationPanel } from '../components/TranslationPanel'
export { default as SentenceOutput } from '../components/SentenceOutput'
export { default as LoadingOverlay } from '../components/LoadingOverlay'
export { default as CorrectionPopover } from '../components/CorrectionPopover'
export { default as MemoryStudio } from '../pages/MemoryStudio'
export { default as DatasetStudio } from '../pages/DatasetStudio'
export { default as AdminUsers } from '../pages/AdminUsers'
export { default as AdminReports } from '../pages/AdminReports'
export { default as AdminSystem } from '../pages/AdminSystem'
