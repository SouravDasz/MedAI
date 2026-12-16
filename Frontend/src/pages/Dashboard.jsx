import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { Activity, ArrowUpRight, CalendarCheck, CalendarDays, CheckCircle2, ClipboardList, FileText, FlaskConical, HeartPulse, Hospital, LayoutDashboard, LogOut, Menu, MessageCircle, Pill, Settings as SettingsIcon, Sparkles, Stethoscope, TriangleAlert, UserRound, X } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import ProfileMenu from '../components/auth/ProfileMenu'
import { getLabReportError, listLabReports } from '../api/labReports'
import medaiLogo from '../assets/medai-logo.svg'
import './Dashboard.css'

function reportDate(value) {
  if (!value) return 'Not provided'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function reportNeedsAttention(report) {
  return Array.isArray(report.parameters) && report.parameters.some((parameter) => {
    const status = String(parameter.status || '').toLowerCase().replace(/[\s-]+/g, '_')
    return status === 'low' || status === 'high' || status === 'needs_review'
  })
}

export default function Dashboard() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [reports, setReports] = useState([])
  const [reportsLoading, setReportsLoading] = useState(true)
  const [reportsError, setReportsError] = useState('')

  useEffect(() => {
    let active = true
    listLabReports()
      .then((response) => { if (active) setReports(Array.isArray(response) ? response : []) })
      .catch((requestError) => { if (active) setReportsError(getLabReportError(requestError)) })
      .finally(() => { if (active) setReportsLoading(false) })
    return () => { active = false }
  }, [])

  const signOut = async () => { await logout(); navigate('/login', { replace: true }) }
  const sortedReports = [...reports].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
  const recentReports = sortedReports.slice(0, 5)
  const analyzedCount = reports.filter((report) => String(report.processing_status).toLowerCase() === 'completed').length
  const attentionCount = reports.filter(reportNeedsAttention).length
  const latestReport = sortedReports[0]
  const latestReportDate = latestReport?.report_date ? reportDate(latestReport.report_date) : 'Not provided'
  const statsReady = !reportsLoading && !reportsError
  const analysisProgress = reports.length ? Math.round((analyzedCount / reports.length) * 100) : 0

  return <AppShell user={user} onLogout={signOut}>
    <div className="dashboard-home">
      <section className="dashboard-hero">
        <div className="dashboard-hero-copy"><span className="dashboard-welcome-label"><Sparkles size={15} /> YOUR HEALTH WORKSPACE</span><h1>Welcome back, {user?.username || 'there'}</h1><p>Your personal health-report workspace.</p></div>
        <div className="dashboard-hero-art" aria-hidden="true"><div className="hero-art-orbit hero-art-orbit-one" /><div className="hero-art-orbit hero-art-orbit-two" /><div className="hero-art-center"><FlaskConical size={37} /></div><span className="hero-art-spark hero-art-spark-one">✦</span><span className="hero-art-spark hero-art-spark-two">✦</span></div>
      </section>

      <section className="dashboard-overview" aria-label="Report overview">
        <article className="dashboard-stat-card"><span className="dashboard-stat-icon stat-icon-blue"><FileText size={18} /></span><strong>{statsReady ? reports.length : '—'}</strong><span>Total reports</span></article>
        <article className="dashboard-stat-card"><span className="dashboard-stat-icon stat-icon-green"><CheckCircle2 size={18} /></span><strong>{statsReady ? analyzedCount : '—'}</strong><span>Analyzed reports</span></article>
        <article className="dashboard-stat-card"><span className="dashboard-stat-icon stat-icon-amber"><TriangleAlert size={18} /></span><strong>{statsReady ? attentionCount : '—'}</strong><span>Reports needing attention</span></article>
        <article className="dashboard-stat-card"><span className="dashboard-stat-icon stat-icon-teal"><CalendarDays size={18} /></span><strong className="dashboard-stat-date">{statsReady ? latestReportDate : '—'}</strong><span>Latest report date</span></article>
      </section>

      <section className="dashboard-analysis-progress" aria-label="Report analysis progress">
        <span className="progress-ring"><Activity size={20} /></span>
        <div className="progress-copy"><strong>Analysis progress</strong><span>{statsReady ? `${analyzedCount} of ${reports.length} reports analyzed` : 'Report activity is loading'}</span></div>
        <div className="progress-track" role="progressbar" aria-label="Reports analyzed" aria-valuemin="0" aria-valuemax="100" aria-valuenow={statsReady ? analysisProgress : 0}><span style={{ width: `${statsReady ? analysisProgress : 0}%` }} /></div>
        <strong className="progress-value">{statsReady ? `${analysisProgress}%` : '—'}</strong>
      </section>

      <section className="dashboard-recent" aria-labelledby="dashboard-recent-title">
        <div className="dashboard-section-heading"><div><p className="eyebrow">REPORT ACTIVITY</p><h2 id="dashboard-recent-title">Recent Reports</h2></div><Link to="/lab-reports/history" className="dashboard-view-all">View All Reports <ArrowUpRight size={16} /></Link></div>
        {reportsLoading
          ? <div className="dashboard-recent-skeleton" aria-label="Loading reports"><span /><span /><span /></div>
          : reportsError
            ? <p className="dashboard-recent-message" role="alert">{reportsError}</p>
            : recentReports.length === 0
              ? <div className="dashboard-recent-empty"><span className="dashboard-empty-icon"><FileText size={21} /></span><div><strong>No reports uploaded yet</strong><p>Your uploaded lab reports will appear here.</p></div><Link to="/lab-reports">Upload a report</Link></div>
              : <div className="dashboard-recent-list">{recentReports.map((report) => <article className="dashboard-recent-row" key={report.id}>
                <span className="recent-report-icon"><FileText size={18} /></span>
                <div className="recent-report-name"><Link to={`/lab-reports/${report.id}`}>{report.original_filename || 'Untitled report'}</Link><span>{String(report.file_type || 'File').toUpperCase()} · {Array.isArray(report.parameters) ? report.parameters.length : 0} parameters</span></div>
                <span className="recent-report-date">{report.report_date ? `Report: ${reportDate(report.report_date)}` : `Uploaded: ${reportDate(report.created_at)}`}</span>
                <span className={`recent-report-status ${String(report.processing_status || 'unknown').toLowerCase().replace(/[\s-]+/g, '_')}`}>{String(report.processing_status || 'unknown').replace(/_/g, ' ')}</span>
                <Link className="recent-report-view" to={`/lab-reports/${report.id}`}>View report</Link>
              </article>)}</div>}
      </section>

      <section className="dashboard-features" aria-labelledby="dashboard-features-title">
        <div className="dashboard-section-heading"><div><p className="eyebrow">YOUR MEDAI TOOLKIT</p><h2 id="dashboard-features-title">Explore MedAI Features</h2></div></div>
        <div className="dashboard-feature-grid">
          <Link to="/lab-reports" className="dashboard-feature-card feature-lab">
            <div className="feature-card-top"><span className="feature-icon" aria-hidden="true"><svg viewBox="0 0 48 48" focusable="false"><path className="report-icon-page" d="M13 6.5h14l8 8V38a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3V9.5a3 3 0 0 1 3-3Z" /><path className="report-icon-fold" d="M27 7v8h8" /><path className="report-icon-line" d="M17 21h14M17 25h10" /><path className="report-icon-chart" d="M17 34h3l2.2-4.5 3.2 7 3-5H32" /></svg></span><span className="feature-card-badge">LAB REPORTS</span></div>
            <div className="feature-card-copy"><h3>Lab Report Analysis</h3><p>Upload your medical laboratory reports and use AI to extract measurements, reference ranges, and analyze report parameters.</p></div>
            <span className="feature-card-action">Explore Feature <ArrowUpRight size={17} /></span>
          </Link>
          <Link to="/lab-reports/history" className="dashboard-feature-card feature-history">
            <div className="feature-card-top"><span className="feature-icon"><CalendarDays size={30} /></span><span className="feature-card-badge">REPORT LIBRARY</span></div>
            <div className="feature-card-copy"><h3>Report History</h3><p>Review, filter and revisit your previously uploaded lab reports.</p></div>
            <span className="feature-card-action">View Reports <ArrowUpRight size={17} /></span>
          </Link>
          <Link to="/healthcare" className="dashboard-feature-card feature-doctor">
            <div className="feature-card-top"><span className="feature-icon"><Stethoscope size={30} /></span><span className="feature-card-badge">CARE NEAR YOU</span></div>
            <div className="feature-card-copy"><h3>Doctor Finder</h3><p>Find nearby doctors and filter facilities by listed specialties.</p></div>
            <span className="feature-card-action">Find a Doctor <ArrowUpRight size={17} /></span>
          </Link>
          <Link to="/healthcare" className="dashboard-feature-card feature-hospital">
            <div className="feature-card-top"><span className="feature-icon"><Hospital size={30} /></span><span className="feature-card-badge">CARE NEAR YOU</span></div>
            <div className="feature-card-copy"><h3>Hospital Finder</h3><p>Explore nearby hospitals, clinics and healthcare providers on a map.</p></div>
            <span className="feature-card-action">Find a Hospital <ArrowUpRight size={17} /></span>
          </Link>
          <article className="dashboard-feature-card feature-coming-soon">
            <div className="feature-card-top"><span className="feature-icon"><ClipboardList size={30} /></span><span className="feature-card-badge">COMING SOON</span></div>
            <div className="feature-card-copy"><h3>Prescription Reader</h3><p>Prescription capture and medicine extraction are planned for a future release.</p></div>
            <span className="feature-card-action">Planned feature</span>
          </article>
          <article className="dashboard-feature-card feature-coming-soon">
            <div className="feature-card-top"><span className="feature-icon"><Pill size={30} /></span><span className="feature-card-badge">COMING SOON</span></div>
            <div className="feature-card-copy"><h3>Medicine Information</h3><p>Clear, accessible medicine reference information is planned.</p></div>
            <span className="feature-card-action">Planned feature</span>
          </article>
          <article className="dashboard-feature-card feature-coming-soon">
            <div className="feature-card-top"><span className="feature-icon"><CalendarCheck size={30} /></span><span className="feature-card-badge">COMING SOON</span></div>
            <div className="feature-card-copy"><h3>Medicine Schedule Tracker</h3><p>Medication reminders and schedule tracking are planned.</p></div>
            <span className="feature-card-action">Planned feature</span>
          </article>
          <article className="dashboard-feature-card feature-coming-soon">
            <div className="feature-card-top"><span className="feature-icon"><Activity size={30} /></span><span className="feature-card-badge">COMING SOON</span></div>
            <div className="feature-card-copy"><h3>Health Trend Analysis</h3><p>Longitudinal health insights based on your records are planned.</p></div>
            <span className="feature-card-action">Planned feature</span>
          </article>
          <article className="dashboard-feature-card feature-coming-soon">
            <div className="feature-card-top"><span className="feature-icon"><MessageCircle size={30} /></span><span className="feature-card-badge">COMING SOON</span></div>
            <div className="feature-card-copy"><h3>AI Health Assistant</h3><p>A conversational health assistant is planned and is not available yet.</p></div>
            <span className="feature-card-action">Planned feature</span>
          </article>
        </div>
      </section>
    </div>
  </AppShell>
}

export function AppShell({ children, user, onLogout }) {
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const title = location.pathname === '/settings' ? 'Settings' : location.pathname === '/profile' ? 'User Profile' : location.pathname === '/lab-reports/history' ? 'Report History' : location.pathname.startsWith('/lab-reports/') ? 'Report Analysis' : location.pathname === '/lab-reports' ? 'Upload Report' : location.pathname === '/healthcare' ? 'Healthcare Finder' : 'Dashboard'
  const logout = () => {
    if (window.confirm('Sign out of MedAI?')) onLogout()
  }
  return <div className={`app-shell app-layout ${mobileOpen ? 'sidebar-open' : ''}`}>
    <aside className="app-sidebar">
      <div className="sidebar-brand-row"><Link className="brand dashboard-brand" to="/dashboard"><img src={medaiLogo} alt="MedAI" /></Link><button type="button" className="sidebar-close" onClick={() => setMobileOpen(false)} aria-label="Close navigation"><X size={20} /></button></div>
      <nav className="sidebar-nav" aria-label="Main navigation">
        <Link className={location.pathname === '/dashboard' ? 'active' : ''} to="/dashboard" onClick={() => setMobileOpen(false)}><LayoutDashboard size={18} /> Dashboard</Link>
        <Link className={location.pathname === '/lab-reports' ? 'active' : ''} to="/lab-reports" onClick={() => setMobileOpen(false)}><FileText size={18} /> Upload Report</Link>
        <Link className={location.pathname.startsWith('/lab-reports/') ? 'active' : ''} to="/lab-reports/history" onClick={() => setMobileOpen(false)}><CalendarDays size={18} /> Report History</Link>
        <Link className={location.pathname === '/healthcare' ? 'active' : ''} to="/healthcare" onClick={() => setMobileOpen(false)}><HeartPulse size={18} /> Doctor Finder</Link>
        <Link className={location.pathname === '/healthcare' ? 'active' : ''} to="/healthcare" onClick={() => setMobileOpen(false)}><Hospital size={18} /> Hospital Finder</Link>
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
