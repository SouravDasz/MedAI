import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, Pencil, X } from 'lucide-react'
import api from '../api/axios'
import { useAuth } from '../context/AuthContext'
import { AppShell } from './Dashboard'

function getInitials(name) {
  return String(name || 'User').trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase()
}

function PasswordField({ label, value, onChange, autoComplete }) {
  const [visible, setVisible] = useState(false)
  return <label className="profile-field"><span>{label}</span><div className="profile-password-input"><input type={visible ? 'text' : 'password'} value={value} onChange={onChange} autoComplete={autoComplete} /><button type="button" onClick={() => setVisible((current) => !current)} aria-label={visible ? 'Hide password' : 'Show password'}>{visible ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>
}

export default function Profile() {
  const { user, logout, fetchCurrentUser } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [profile, setProfile] = useState(user)
  const [modal, setModal] = useState(new URLSearchParams(location.search).get('modal'))
  const [username, setUsername] = useState(user?.username || '')
  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    api.get('/users/me')
      .then((response) => {
        setProfile(response.data)
        setUsername(response.data.username)
      })
      .catch(() => setProfile(user))
  }, [user])

  useEffect(() => {
    setModal(new URLSearchParams(location.search).get('modal'))
  }, [location.search])

  useEffect(() => {
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setModal(null)
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [])

  const closeModal = () => {
    setModal(null)
    setError('')
    setMessage('')
    navigate('/profile', { replace: true })
  }

  const saveProfile = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const response = await api.patch('/users/me', { username: username.trim() })
      setProfile(response.data)
      await fetchCurrentUser()
      setMessage('Profile updated successfully.')
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Unable to update profile.')
    } finally {
      setBusy(false)
    }
  }

  const savePassword = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    if (passwords.next !== passwords.confirm) return setError('New password and confirmation do not match.')
    if (passwords.next.length < 8) return setError('New password must be at least 8 characters.')
    setBusy(true)
    try {
      await api.patch('/users/me/password', { current_password: passwords.current, new_password: passwords.next })
      setPasswords({ current: '', next: '', confirm: '' })
      setMessage('Password changed successfully.')
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Unable to change password.')
    } finally {
      setBusy(false)
    }
  }

  const signOut = async () => { await logout(); navigate('/login', { replace: true }) }
  if (!profile) return null

  return <AppShell user={profile} onLogout={signOut}>
    <div className="page-heading"><div><p className="eyebrow">Account</p><h1>User Profile</h1><p className="supporting-text">View and manage your MedAI account information.</p></div></div>
    <section className="profile-page-card">
      <div className="profile-page-header"><span className="profile-avatar profile-avatar-xl">{getInitials(profile.username)}</span><div><p className="eyebrow">Personal profile</p><h2>{profile.username}</h2><span className={profile.is_verified ? 'verified' : 'profile-unverified'}>{profile.is_verified ? '✓ Verified account' : 'Unverified account'}</span></div><button type="button" className="button button-primary" onClick={() => setModal('edit')}><Pencil size={16} /> Edit Profile</button></div>
      <dl className="profile-details"><div><dt>Username</dt><dd>{profile.username}</dd></div><div><dt>Email address</dt><dd>{profile.email}</dd></div><div><dt>Verification status</dt><dd>{profile.is_verified ? 'Verified' : 'Unverified'}</dd></div><div><dt>Account created</dt><dd>{profile.created_at ? new Date(profile.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '—'}</dd></div></dl>
    </section>
    {modal && <div className="profile-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal() }}><section className="profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-modal-title"><button type="button" className="profile-modal-close" onClick={closeModal} aria-label="Close"><X size={18} /></button>
      {modal === 'edit' && <><p className="eyebrow">Personal information</p><h2 id="profile-modal-title">Edit Profile</h2><form className="profile-modal-form" onSubmit={saveProfile}><label className="profile-field"><span>Username</span><input value={username} onChange={(event) => setUsername(event.target.value)} minLength={3} maxLength={100} required /></label>{error && <p className="profile-message profile-message-error">{error}</p>}{message && <p className="profile-message profile-message-success">{message}</p>}<div className="profile-modal-actions"><button type="button" className="button button-secondary" onClick={closeModal}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Saving...' : 'Save Changes'}</button></div></form></>}
      {modal === 'password' && <><p className="eyebrow">Security</p><h2 id="profile-modal-title">Change Password</h2>{profile.has_password ? <form className="profile-modal-form" onSubmit={savePassword}><PasswordField label="Current Password" value={passwords.current} onChange={(event) => setPasswords({ ...passwords, current: event.target.value })} autoComplete="current-password" /><PasswordField label="New Password" value={passwords.next} onChange={(event) => setPasswords({ ...passwords, next: event.target.value })} autoComplete="new-password" /><PasswordField label="Confirm New Password" value={passwords.confirm} onChange={(event) => setPasswords({ ...passwords, confirm: event.target.value })} autoComplete="new-password" />{error && <p className="profile-message profile-message-error">{error}</p>}{message && <p className="profile-message profile-message-success">{message}</p>}<div className="profile-modal-actions"><button type="button" className="button button-secondary" onClick={closeModal}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Updating...' : 'Update Password'}</button></div></form> : <div className="profile-message profile-message-info">This Google-only account does not have a password.</div>}</>}
    </section></div>}
  </AppShell>
}
