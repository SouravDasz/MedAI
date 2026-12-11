import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { LayoutDashboard, Settings as SettingsIcon, UserRound, LogOut, Menu, X, Pencil, KeyRound } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import ProfileMenu from '../components/auth/ProfileMenu'
import medaiLogo from '../assets/medai-logo.svg'

export default function Dashboard() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const signOut = async () => { await logout(); navigate('/login', { replace: true }) }
  return <AppShell user={user} onLogout={signOut}>
    <div className="page-heading dashboard-welcome"><div><p className="eyebrow">Overview</p><h1>Welcome back, {user.username}</h1><p className="supporting-text">Manage your account and access your MedAI workspace.</p></div></div>
    <section className="account-intro"><div><p className="eyebrow">Account workspace</p><h2>Everything for your MedAI account</h2><p>Review your profile, update account information, and keep your password secure from one place.</p></div></section>
    <div className="dashboard-grid">
      <article className="info-card profile-summary-card"><p className="eyebrow">Profile summary</p><h2>{user.username}</h2><dl><div><dt>Email address</dt><dd>{user.email}</dd></div><div><dt>Account status</dt><dd><span className={user.is_verified ? 'verified' : 'profile-unverified'}>{user.is_verified ? '✓ Verified' : 'Unverified'}</span></dd></div><div><dt>Member since</dt><dd>{user.created_at ? new Date(user.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '—'}</dd></div></dl></article>
      <article className="info-card quick-access-card"><p className="eyebrow">Quick access</p><h2>Account management</h2><div className="quick-access-actions"><Link to="/profile"><UserRound size={18} /> <span>View Profile</span><b>→</b></Link><Link to="/profile?modal=edit"><Pencil size={18} /> <span>Edit Profile</span><b>→</b></Link><Link to="/profile?modal=password"><KeyRound size={18} /> <span>Change Password</span><b>→</b></Link></div></article>
    </div>
  </AppShell>
}

export function AppShell({ children, user, onLogout }) {
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const title = location.pathname === '/settings' ? 'Settings' : location.pathname === '/profile' ? 'User Profile' : 'Dashboard'
  const logout = () => {
    if (window.confirm('Sign out of MedAI?')) onLogout()
  }
  return <div className={`app-shell app-layout ${mobileOpen ? 'sidebar-open' : ''}`}>
    <aside className="app-sidebar">
      <div className="sidebar-brand-row"><Link className="brand dashboard-brand" to="/dashboard"><img src={medaiLogo} alt="MedAI" /></Link><button type="button" className="sidebar-close" onClick={() => setMobileOpen(false)} aria-label="Close navigation"><X size={20} /></button></div>
      <nav className="sidebar-nav" aria-label="Main navigation">
        <Link className={location.pathname === '/dashboard' ? 'active' : ''} to="/dashboard" onClick={() => setMobileOpen(false)}><LayoutDashboard size={18} /> Dashboard</Link>
        <Link className={location.pathname === '/profile' ? 'active' : ''} to="/profile" onClick={() => setMobileOpen(false)}><UserRound size={18} /> User Profile</Link>
        <Link className={location.pathname === '/settings' ? 'active' : ''} to="/settings" onClick={() => setMobileOpen(false)}><SettingsIcon size={18} /> Settings</Link>
      </nav>
      <button type="button" className="sidebar-logout" onClick={logout}><LogOut size={18} /> Logout</button>
    </aside>
    {mobileOpen && <button type="button" className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
    <div className="app-main">
      <header className="app-header"><div className="topbar-left"><button type="button" className="sidebar-toggle" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu size={20} /></button><h2>{title}</h2></div><ProfileMenu user={user} onLogout={onLogout} /></header>
      <main className="app-content">{children}</main>
    </div>
  </div>
}
