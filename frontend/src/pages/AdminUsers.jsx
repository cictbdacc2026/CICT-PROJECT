import { useEffect, useMemo, useState } from 'react'
import { createUser, deleteUser, getSession, listUsers, updateUser } from '../auth'
import { useLang } from '../i18n'
import { AdminPage, ConfirmDialog, Dialog, SearchBox, Segmented, Stats, fmtDate, useToast } from '../components/admin/AdminKit'

// Access control: who can sign in, and what each account may do. An
// administrator adds accounts, makes a reader an administrator or back,
// blocks or restores sign-in, sets a new password, or deletes an account.
// The server refuses what would lock the site out (your own account, the
// owner's, the last administrator); the page says so before it is tried.

const initials = name => (name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()

const Icon = ({ d }) => <svg className="adm-i" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d={d} /></svg>
const I = {
  plus: 'M10 4v12M4 10h12',
  up: 'M10 15V5M5.5 9.5L10 5l4.5 4.5',
  down: 'M10 5v10M5.5 10.5L10 15l4.5-4.5',
  block: 'M10 2.8a7.2 7.2 0 1 0 0 14.4 7.2 7.2 0 0 0 0-14.4zM4.9 4.9l10.2 10.2',
  restore: 'M4 10a6 6 0 1 0 1.8-4.3M4 3.5v3.2h3.2',
  key: 'M12.5 3.5a4 4 0 1 1-3.6 5.8L3.5 14.7v2h2.2v-1.6h1.6v-1.6h1.6l1.4-1.4a4 4 0 0 1 2.2-8.6zM13.5 6.5h.01',
  trash: 'M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6',
  phone: 'M7 2.5h6a1.2 1.2 0 0 1 1.2 1.2v12.6A1.2 1.2 0 0 1 13 17.5H7a1.2 1.2 0 0 1-1.2-1.2V3.7A1.2 1.2 0 0 1 7 2.5zM9 15h2M4 4l12 12',
}
const lock = <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="4.5" y="9" width="11" height="8" rx="1.5" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /></svg>
const shield = <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 2.5l6 2.2v4.6c0 3.9-2.6 6.7-6 8.2-3.4-1.5-6-4.3-6-8.2V4.7z" /><path d="M7.3 10l1.9 1.9 3.6-3.8" /></svg>

// a password that is easy to read out: no 0/O or 1/l
const newPassword = () => {
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint32Array(12))
  return [...bytes].map(b => abc[b % abc.length]).join('').replace(/(.{4})(?!$)/g, '$1-')
}

function PasswordField({ value, onChange, label, hint }) {
  const { t } = useLang()
  return (
    <label className="adm-field">
      <span>{label}</span>
      <span className="adm-pass">
        <input type="text" value={value} onChange={e => onChange(e.target.value)} minLength={8} maxLength={128} required autoComplete="new-password" spellCheck={false} />
        <button type="button" className="wsp-btn wsp-btn--small" onClick={() => onChange(newPassword())}>{t('Suggest one', 'ஒன்றைப் பரிந்துரை')}</button>
      </span>
      <span className="adm-field-hint">{hint}</span>
    </label>
  )
}

function AddAccount({ onClose, onCreated }) {
  const { t } = useLang()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState(newPassword)
  const [role, setRole] = useState('user')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const submit = async e => {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      const { user } = await createUser({ name: name.trim(), email: email.trim(), password, role })
      onCreated(user, password)
    } catch (err) { setError(err.message); setBusy(false) }
  }
  return (
    <Dialog title={t('Add an account', 'கணக்கைச் சேர்')} status={t('Access control', 'அணுகல் கட்டுப்பாடு')} statusTone="tip" onClose={onClose} busy={busy} className="adm-confirm">
      <form className="adm-form" onSubmit={submit}>
        <label className="adm-field">
          <span>{t('Name', 'பெயர்')}</span>
          <input value={name} onChange={e => setName(e.target.value)} required maxLength={80} autoComplete="off" data-autofocus />
        </label>
        <label className="adm-field">
          <span>{t('Email', 'மின்னஞ்சல்')}</span>
          <input type="email" value={email} onChange={e => setEmail(e.target.value)} required maxLength={254} autoComplete="off" spellCheck={false} />
        </label>
        <PasswordField value={password} onChange={setPassword} label={t('Password', 'கடவுச்சொல்')}
          hint={t('At least 8 characters. Give it to the person privately.', 'குறைந்தது 8 எழுத்துகள். அவரிடம் தனிப்பட்ட முறையில் தெரிவியுங்கள்.')} />
        <fieldset className="adm-roles">
          <legend>{t('Role', 'பொறுப்பு')}</legend>
          <label className="adm-role">
            <input type="radio" name="role" value="user" checked={role === 'user'} onChange={() => setRole('user')} />
            <strong>{t('Reader', 'வாசகர்')}</strong>
            <span>{t('Reads inscriptions in the workspace.', 'பணியிடத்தில் கல்வெட்டுகளைப் படிக்கலாம்.')}</span>
          </label>
          <label className="adm-role">
            <input type="radio" name="role" value="admin" checked={role === 'admin'} onChange={() => setRole('admin')} />
            <strong>{t('Administrator', 'நிர்வாகி')}</strong>
            <span>{t('Everything here, including access.', 'அணுகல் உட்பட இங்குள்ள அனைத்தும்.')}</span>
          </label>
        </fieldset>
        {error && <p className="adm-form-error" role="alert">{error}</p>}
        <div className="adm-dialog-actions" style={{ marginTop: '0.25rem' }}>
          <button type="button" className="wsp-btn" onClick={onClose} disabled={busy}>{t('Cancel', 'ரத்து செய்')}</button>
          <button type="submit" className="wsp-btn wsp-btn--primary" disabled={busy || password.length < 8}>{t('Create account', 'கணக்கை உருவாக்கு')}</button>
        </div>
      </form>
    </Dialog>
  )
}

function SetPassword({ user, onClose, onDone }) {
  const { t } = useLang()
  const [password, setPassword] = useState(newPassword)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const submit = async e => {
    e.preventDefault()
    setBusy(true); setError(null)
    try { await updateUser(user.id, { password }); onDone(password) } catch (err) { setError(err.message); setBusy(false) }
  }
  return (
    <Dialog title={t(`New password for ${user.name}`, `${user.name} — புதிய கடவுச்சொல்`)} status={user.email} statusTone="tip" onClose={onClose} busy={busy} className="adm-confirm">
      <form className="adm-form" onSubmit={submit}>
        <PasswordField value={password} onChange={setPassword} label={t('New password', 'புதிய கடவுச்சொல்')}
          hint={t('Their old password stops working at once. Give them this one privately.', 'பழைய கடவுச்சொல் உடனே செயலிழக்கும். இதை அவரிடம் தனிப்பட்ட முறையில் தெரிவியுங்கள்.')} />
        {error && <p className="adm-form-error" role="alert">{error}</p>}
        <div className="adm-dialog-actions" style={{ marginTop: '0.25rem' }}>
          <button type="button" className="wsp-btn" onClick={onClose} disabled={busy}>{t('Cancel', 'ரத்து செய்')}</button>
          <button type="submit" className="wsp-btn wsp-btn--primary" disabled={busy || password.length < 8}>{t('Set password', 'கடவுச்சொல்லை அமை')}</button>
        </div>
      </form>
    </Dialog>
  )
}

// After an account is made or a password set: the password, once, to pass on.
function Handover({ user, password, created, onClose }) {
  const { t } = useLang()
  const [copied, setCopied] = useState(false)
  const copy = () => navigator.clipboard?.writeText(password).then(() => setCopied(true)).catch(() => {})
  return (
    <Dialog title={created ? t('Account created', 'கணக்கு உருவானது') : t('Password changed', 'கடவுச்சொல் மாற்றப்பட்டது')}
      status={user.email} onClose={onClose} className="adm-confirm">
      <div className="adm-confirm-body">
        <p>{t(`Give ${user.name} this password privately, in person or by a message only they can read. It is not shown again.`,
          `இந்தக் கடவுச்சொல்லை ${user.name} அவர்களிடம் நேரில் அல்லது அவர் மட்டுமே படிக்கக்கூடிய செய்தியில் தெரிவியுங்கள். இது மீண்டும் காட்டப்படாது.`)}</p>
        <div className="adm-pass">
          <input className="adm-handover" readOnly value={password} aria-label={t('Password', 'கடவுச்சொல்')} onFocus={e => e.target.select()} />
          <button type="button" className="wsp-btn wsp-btn--small" onClick={copy}>{copied ? t('Copied', 'நகலெடுக்கப்பட்டது') : t('Copy', 'நகலெடு')}</button>
        </div>
      </div>
      <div className="adm-dialog-actions">
        <button type="button" data-autofocus className="wsp-btn wsp-btn--primary" onClick={onClose}>{t('Done', 'முடிந்தது')}</button>
      </div>
    </Dialog>
  )
}

export default function AdminUsers() {
  const { t, lang } = useLang()
  const me = getSession()?.user
  const [users, setUsers] = useState(null)
  const [error, setError] = useState(null)
  const [query, setQuery] = useState('')
  const [show, setShow] = useState('all')
  const [ask, setAsk] = useState(null) // { kind, user }
  const [toast, notify] = useToast()

  const load = () => listUsers().then(d => { setUsers(d.users); setError(null) }).catch(e => setError(e.message))
  useEffect(() => { load() }, [])
  const replace = u => setUsers(list => list.map(x => (x.id === u.id ? u : x)))

  const counts = useMemo(() => {
    const list = users || []
    return {
      all: list.length,
      admin: list.filter(u => u.role === 'admin').length,
      user: list.filter(u => u.role !== 'admin').length,
      blocked: list.filter(u => u.disabled).length,
    }
  }, [users])
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (users || []).filter(u =>
      (show === 'all' || (show === 'blocked' ? u.disabled : u.role === show)) &&
      (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)))
  }, [users, query, show])

  // why an account's access can't be changed here, if it can't
  const lockedBecause = u => (u.id === me?.id ? t('Your own account', 'உங்கள் கணக்கு')
    : u.owner ? t('Owner, set in the server configuration', 'உரிமையாளர் (சர்வர் அமைப்பில்)') : null)
  const activeAdmins = (users || []).filter(u => u.role === 'admin' && !u.disabled).length

  const change = async (u, patch, msg) => {
    const { user } = await updateUser(u.id, patch)
    replace(user)
    notify(msg)
  }

  const dialog = ask && (() => {
    const u = ask.user || {}
    const name = <strong>{u.name}</strong>
    switch (ask.kind) {
      case 'promote': return (
        <ConfirmDialog title={t('Make this account an administrator?', 'இந்தக் கணக்கை நிர்வாகியாக்கவா?')} status={u.email}
          confirmLabel={t('Make administrator', 'நிர்வாகியாக்கு')} onClose={() => setAsk(null)}
          onConfirm={() => change(u, { role: 'admin' }, t(`${u.name} is now an administrator.`, `${u.name} இப்போது நிர்வாகி.`))}>
          <p>{name} {t('will be able to use the verification workstation, correction memory and training data, and to manage every account here, including yours.', 'சரிபார்ப்புப் பணியிடம், சேமித்த திருத்தங்கள், பயிற்சித் தரவு ஆகியவற்றைப் பயன்படுத்தவும், உங்களுடையது உட்பட எல்லாக் கணக்குகளையும் நிர்வகிக்கவும் முடியும்.')}</p>
          <p>{t('It takes effect on their next action; they do not need to sign in again.', 'அவர்களின் அடுத்த செயலிலேயே இது நடைமுறைக்கு வரும்; மீண்டும் உள்நுழையத் தேவையில்லை.')}</p>
        </ConfirmDialog>
      )
      case 'demote': return (
        <ConfirmDialog title={t('Make this account a reader?', 'இந்தக் கணக்கை வாசகராக்கவா?')} status={u.email}
          confirmLabel={t('Make reader', 'வாசகராக்கு')} onClose={() => setAsk(null)}
          onConfirm={() => change(u, { role: 'user' }, t(`${u.name} is now a reader.`, `${u.name} இப்போது வாசகர்.`))}>
          <p>{name} {t('will keep their readings and can still read inscriptions, but loses the administrators’ pages at once.', 'தங்கள் வாசிப்புகளை வைத்துக்கொண்டு கல்வெட்டுகளைப் படிக்கலாம்; ஆனால் நிர்வாகப் பக்கங்கள் உடனே கிடைக்காது.')}</p>
        </ConfirmDialog>
      )
      case 'block': return (
        <ConfirmDialog danger title={t('Block sign-in for this account?', 'இந்தக் கணக்கின் உள்நுழைவைத் தடுக்கவா?')} status={u.email}
          confirmLabel={t('Block sign-in', 'உள்நுழைவைத் தடு')} onClose={() => setAsk(null)}
          onConfirm={() => change(u, { disabled: true }, t(`${u.name} can no longer sign in.`, `${u.name} இனி உள்நுழைய முடியாது.`))}>
          <p>{name} {t('is signed out everywhere and cannot sign in until you restore the account.', 'எல்லா இடங்களிலிருந்தும் வெளியேற்றப்படுவார்; நீங்கள் மீட்டமைக்கும் வரை உள்நுழைய முடியாது.')}</p>
          <p>{t('Nothing is deleted: their readings stay, and restoring brings everything back.', 'எதுவும் நீக்கப்படாது: வாசிப்புகள் அப்படியே இருக்கும்; மீட்டமைத்தால் எல்லாம் திரும்பும்.')}</p>
        </ConfirmDialog>
      )
      case 'delete': return (
        <ConfirmDialog danger title={t('Delete this account?', 'இந்தக் கணக்கை நீக்கவா?')} status={u.email}
          confirmLabel={t('Delete account', 'கணக்கை நீக்கு')} onClose={() => setAsk(null)}
          onConfirm={async () => {
            await deleteUser(u.id)
            setUsers(list => list.filter(x => x.id !== u.id))
            notify(t(`${u.name}’s account was deleted.`, `${u.name} அவர்களின் கணக்கு நீக்கப்பட்டது.`))
          }}>
          <p>{name} {t('loses access for good', 'நிரந்தரமாக அணுகலை இழப்பார்')}{u.readings > 0
            ? t(`, and their ${u.readings} saved reading${u.readings === 1 ? '' : 's'} are deleted with it.`, `; சேமித்த ${u.readings} வாசிப்புகளும் சேர்ந்து நீக்கப்படும்.`)
            : t('.', '.')}</p>
          <p>{t('This cannot be undone. To stop them signing in for now, block the account instead.', 'இதைத் திரும்பப் பெற முடியாது. தற்காலிகமாகத் தடுக்க, நீக்குவதற்குப் பதிலாக உள்நுழைவைத் தடுங்கள்.')}</p>
        </ConfirmDialog>
      )
      case 'twostep': return (
        <ConfirmDialog danger title={t('Turn off two-step sign-in?', 'இரண்டு-படி உள்நுழைவை நிறுத்தவா?')} status={u.email}
          confirmLabel={t('Turn off', 'நிறுத்து')} onClose={() => setAsk(null)}
          onConfirm={() => change(u, { reset_two_factor: true }, t(`${u.name} signs in with the password alone now.`, `${u.name} இனி கடவுச்சொல் மட்டும் கொண்டு உள்நுழைவார்.`))}>
          <p>{t('Do this only when the person has lost the phone with their authenticator app and their recovery codes, and you are sure it is them asking.',
            'அங்கீகாரச் செயலியுள்ள கைபேசியையும் மீட்புக் குறியீடுகளையும் அவர் இழந்திருந்து, கேட்பது அவரே என்று உறுதியாகத் தெரிந்தால் மட்டுமே இதைச் செய்யுங்கள்.')}</p>
          <p>{t('They can turn it on again from their account.', 'அவர் தம் கணக்கிலிருந்து இதை மீண்டும் இயக்கலாம்.')}</p>
        </ConfirmDialog>
      )
      case 'password': return (
        <SetPassword user={u} onClose={() => setAsk(null)}
          onDone={pw => setAsk({ kind: 'handover', user: u, password: pw, created: false })} />
      )
      case 'add': return (
        <AddAccount onClose={() => setAsk(null)}
          onCreated={(user, pw) => {
            setUsers(list => [user, ...(list || [])])
            setAsk({ kind: 'handover', user, password: pw, created: true })
          }} />
      )
      case 'handover': return (
        <Handover user={u} password={ask.password} created={ask.created} onClose={() => setAsk(null)} />
      )
      default: return null
    }
  })()

  const roleLabel = u => (u.role === 'admin' ? t('Administrator', 'நிர்வாகி') : t('Reader', 'வாசகர்'))

  return (
    <AdminPage
      title={t('Access control', 'அணுகல் கட்டுப்பாடு')}
      lede={t('Everyone who can sign in, and what each account may do. Changes take effect on the account’s next action.',
        'உள்நுழையக்கூடிய அனைவரும், ஒவ்வொரு கணக்கும் என்ன செய்யலாம் என்பதும். மாற்றங்கள் அந்தக் கணக்கின் அடுத்த செயலிலேயே நடைமுறைக்கு வரும்.')}
      actions={<button type="button" className="wsp-btn wsp-btn--primary" onClick={() => setAsk({ kind: 'add' })} disabled={!users}><Icon d={I.plus} />{t('Add account', 'கணக்கைச் சேர்')}</button>}
    >
      <Stats items={[
        { label: t('Accounts', 'கணக்குகள்'), value: users ? counts.all : '–' },
        { label: t('Administrators', 'நிர்வாகிகள்'), value: users ? counts.admin : '–', sub: users ? t(`${activeAdmins} active`, `${activeAdmins} செயலில்`) : null },
        { label: t('Readers', 'வாசகர்கள்'), value: users ? counts.user : '–' },
        { label: t('Blocked', 'தடுக்கப்பட்டவை'), value: users ? counts.blocked : '–', tone: counts.blocked ? 'warn' : undefined },
      ]} />

      {error && (
        <div className="adm-error" role="alert">
          <span>{error}</span>
          <button type="button" className="wsp-btn wsp-btn--small" onClick={load}>{t('Try again', 'மீண்டும் முயல்')}</button>
        </div>
      )}

      <section className="wsp-card acc-list" aria-label={t('Accounts', 'கணக்குகள்')}>
        <div className="adm-tools">
          <SearchBox value={query} onChange={setQuery} label={t('Search accounts', 'கணக்குகளைத் தேடு')} placeholder={t('Search by name or email', 'பெயர் அல்லது மின்னஞ்சல் மூலம் தேடுங்கள்')} />
          <div className="adm-tools-end">
            <Segmented label={t('Show', 'காட்டு')} value={show} onChange={setShow} options={[
              { value: 'all', label: t('All', 'அனைத்தும்'), count: counts.all },
              { value: 'admin', label: t('Administrators', 'நிர்வாகிகள்'), count: counts.admin },
              { value: 'user', label: t('Readers', 'வாசகர்கள்'), count: counts.user },
              { value: 'blocked', label: t('Blocked', 'தடுக்கப்பட்டவை'), count: counts.blocked },
            ]} />
          </div>
        </div>

        {!users && !error && (
          <div className="adm-loading"><span className="wsp-spin" aria-hidden="true" />{t('Loading accounts…', 'கணக்குகள் ஏற்றப்படுகின்றன…')}</div>
        )}
        {users && shown.length === 0 && (
          <div className="adm-empty">
            <strong>{query ? t('No account matches your search', 'நீங்கள் தேடியதுடன் எந்தக் கணக்கும் பொருந்தவில்லை') : t('No accounts here', 'இங்கே கணக்குகள் இல்லை')}</strong>
            <p>{query ? t('Check the spelling, or search by email.', 'எழுத்துப்பிழையைச் சரிபாருங்கள், அல்லது மின்னஞ்சல் மூலம் தேடுங்கள்.') : t('Choose another filter above.', 'மேலே வேறு வடிகட்டியைத் தேர்வு செய்யுங்கள்.')}</p>
          </div>
        )}
        {users && shown.length > 0 && (
          <table className="acc-table">
            <thead>
              <tr>
                <th scope="col">{t('Account', 'கணக்கு')}</th>
                <th scope="col">{t('Role', 'பொறுப்பு')}</th>
                <th scope="col">{t('Readings', 'வாசிப்புகள்')}</th>
                <th scope="col" className="acc-col-joined">{t('Joined', 'இணைந்தது')}</th>
                <th scope="col">{t('Last sign-in', 'கடைசி உள்நுழைவு')}</th>
                <th scope="col"><span className="visually-hidden">{t('Actions', 'செயல்கள்')}</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map(u => {
                const locked = lockedBecause(u)
                return (
                  <tr key={u.id} className={u.disabled ? 'is-blocked' : undefined}>
                    <td className="acc-col-who">
                      <div className="acc-who">
                        <span className={`acc-avatar${u.disabled ? ' is-blocked' : u.role === 'admin' ? ' is-admin' : ''}`} aria-hidden="true">{initials(u.name)}</span>
                        <div className="acc-who-text">
                          <div className="acc-who-name">
                            <strong>{u.name}</strong>
                            {u.id === me?.id && <span className="adm-badge adm-badge--you">{t('You', 'நீங்கள்')}</span>}
                            {u.owner && <span className="adm-badge adm-badge--owner">{t('Owner', 'உரிமையாளர்')}</span>}
                            {u.disabled && <span className="adm-badge adm-badge--blocked">{t('Blocked', 'தடுக்கப்பட்டது')}</span>}
                            {u.two_factor && <span className="adm-badge adm-badge--good" title={t('Signs in with a code from an app as well', 'செயலியின் குறியீட்டுடனும் உள்நுழைகிறார்')}>{t('Two-step', 'இரு-படி')}</span>}
                          </div>
                          <span className="acc-who-mail">{u.email}</span>
                        </div>
                      </div>
                    </td>
                    <td data-label={t('Role', 'பொறுப்பு')}>
                      <span className={`adm-badge${u.role === 'admin' ? ' adm-badge--admin' : ''}`}>{roleLabel(u)}</span>
                    </td>
                    <td data-label={t('Readings', 'வாசிப்புகள்')} className="acc-num">{u.readings}</td>
                    <td data-label={t('Joined', 'இணைந்தது')} className="acc-when acc-col-joined">{fmtDate(u.created_at, lang)}</td>
                    <td data-label={t('Last sign-in', 'கடைசி உள்நுழைவு')} className="acc-when">{fmtDate(u.last_login_at, lang, true) || t('Never', 'இல்லை')}</td>
                    <td className="acc-col-actions">
                      {locked ? (
                        <div className="acc-actions">
                          <span className="acc-locked">{lock}{locked}</span>
                          {u.id === me?.id && (
                            <button type="button" className="wsp-btn wsp-btn--ghost" onClick={() => setAsk({ kind: 'password', user: u })}><Icon d={I.key} />{t('Password', 'கடவுச்சொல்')}</button>
                          )}
                        </div>
                      ) : (
                        <div className="acc-actions">
                          {!u.disabled && (u.role === 'admin'
                            ? <button type="button" className="wsp-btn" onClick={() => setAsk({ kind: 'demote', user: u })} disabled={activeAdmins <= 1}
                                title={activeAdmins <= 1 ? t('At least one active administrator must remain.', 'குறைந்தது ஒரு நிர்வாகி செயலில் இருக்க வேண்டும்.') : undefined}><Icon d={I.down} />{t('Make reader', 'வாசகராக்கு')}</button>
                            : <button type="button" className="wsp-btn" onClick={() => setAsk({ kind: 'promote', user: u })}><Icon d={I.up} />{t('Make administrator', 'நிர்வாகியாக்கு')}</button>)}
                          {u.disabled
                            ? <button type="button" className="wsp-btn" onClick={() => change(u, { disabled: false }, t(`${u.name} can sign in again.`, `${u.name} மீண்டும் உள்நுழையலாம்.`)).catch(e => notify(e.message, false))}><Icon d={I.restore} />{t('Restore sign-in', 'உள்நுழைவை மீட்டமை')}</button>
                            : <button type="button" className="wsp-btn" onClick={() => setAsk({ kind: 'block', user: u })} disabled={u.role === 'admin' && activeAdmins <= 1}><Icon d={I.block} />{t('Block', 'தடு')}</button>}
                          {u.two_factor && (
                            <button type="button" className="wsp-btn wsp-btn--ghost acc-icon" onClick={() => setAsk({ kind: 'twostep', user: u })}
                              aria-label={t(`Turn off two-step sign-in for ${u.name}`, `${u.name} — இரண்டு-படி உள்நுழைவை நிறுத்து`)} title={t('Turn off two-step sign-in', 'இரண்டு-படி உள்நுழைவை நிறுத்து')}><Icon d={I.phone} /></button>
                          )}
                          <button type="button" className="wsp-btn wsp-btn--ghost acc-icon" onClick={() => setAsk({ kind: 'password', user: u })} aria-label={t(`Set a new password for ${u.name}`, `${u.name} — புதிய கடவுச்சொல்`)} title={t('Set a new password', 'புதிய கடவுச்சொல்')}><Icon d={I.key} /></button>
                          <button type="button" className="wsp-btn wsp-btn--danger acc-icon" onClick={() => setAsk({ kind: 'delete', user: u })} disabled={u.role === 'admin' && !u.disabled && activeAdmins <= 1}
                            aria-label={t(`Delete ${u.name}’s account`, `${u.name} கணக்கை நீக்கு`)} title={t('Delete account', 'கணக்கை நீக்கு')}><Icon d={I.trash} /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>

      <div className="acc-info">
        <section className="wsp-card" aria-labelledby="acc-roles-title">
          <h2 id="acc-roles-title" className="adm-section-title">{t('What each role can do', 'ஒவ்வொரு பொறுப்பும் என்ன செய்யலாம்')}</h2>
          <ul className="acc-roles-list">
            <li><span className="adm-badge">{t('Reader', 'வாசகர்')}</span><strong>{t('The reading workspace', 'வாசிப்புப் பணியிடம்')}</strong>
              <span>{t('Reads inscriptions from photos and keeps their readings in their account.', 'படங்களிலிருந்து கல்வெட்டுகளைப் படித்து, வாசிப்புகளைத் தங்கள் கணக்கில் வைத்துக்கொள்ளலாம்.')}</span></li>
            <li><span className="adm-badge adm-badge--admin">{t('Administrator', 'நிர்வாகி')}</span><strong>{t('Everything on these pages', 'இந்தப் பக்கங்களில் உள்ள அனைத்தும்')}</strong>
              <span>{t('The verification workstation, correction memory, training data, and access control.', 'சரிபார்ப்புப் பணியிடம், சேமித்த திருத்தங்கள், பயிற்சித் தரவு, அணுகல் கட்டுப்பாடு.')}</span></li>
            <li><span className="adm-badge adm-badge--blocked">{t('Blocked', 'தடுக்கப்பட்டது')}</span><strong>{t('No sign-in', 'உள்நுழைவு இல்லை')}</strong>
              <span>{t('Signed out at once and kept out; their readings stay until the account is deleted.', 'உடனே வெளியேற்றப்படுவார்; கணக்கு நீக்கப்படும் வரை வாசிப்புகள் இருக்கும்.')}</span></li>
          </ul>
        </section>
        <section className="wsp-card" aria-labelledby="acc-rules-title">
          <h2 id="acc-rules-title" className="adm-section-title">{t('Safeguards', 'பாதுகாப்புகள்')}</h2>
          <ul className="acc-rules">
            <li>{shield}{t('You cannot change or delete your own account, so you never lock yourself out.', 'உங்கள் சொந்தக் கணக்கை மாற்றவோ நீக்கவோ முடியாது; அதனால் நீங்கள் ஒருபோதும் வெளியே பூட்டப்பட மாட்டீர்கள்.')}</li>
            <li>{shield}{t('The owner’s account, named in the server configuration, always stays an active administrator, and only the owner can change its password.', 'சர்வர் அமைப்பில் குறிப்பிடப்பட்ட உரிமையாளர் கணக்கு எப்போதும் செயலில் உள்ள நிர்வாகியாகவே இருக்கும்; அதன் கடவுச்சொல்லை உரிமையாளர் மட்டுமே மாற்றலாம்.')}</li>
            <li>{shield}{t('At least one active administrator always remains.', 'குறைந்தது ஒரு நிர்வாகி எப்போதும் செயலில் இருப்பார்.')}</li>
          </ul>
        </section>
      </div>

      {dialog}
      {toast}
    </AdminPage>
  )
}
