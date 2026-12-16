import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Check, ChevronDown, Download, FileText, Search, Trash2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { AppShell } from './Dashboard'
import { deleteLabReport, downloadLabReport, getLabReportError, listLabReports } from '../api/labReports'
import { useAuth } from '../context/AuthContext'
import './ReportHistory.css'

function displayDate(value) {
  if (!value) return 'Not provided'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function dateValue(value) {
  if (!value) return null
  const date = new Date(value).getTime()
  return Number.isNaN(date) ? null : date
}

function statusClass(status) {
  const value = String(status || 'unknown').toLowerCase().replace(/[\s-]+/g, '_')
  if (value === 'completed') return 'history-status-completed'
  if (value === 'processing') return 'history-status-processing'
  if (value === 'processing_failed' || value === 'failed') return 'history-status-failed'
  return 'history-status-unknown'
}

function HistorySelect({ label, value, options, onChange }) {
  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const labelId = `history-select-${label.toLowerCase().replace(/\s+/g, '-')}`
  const selectedOption = options.find((option) => option.value === value) || options[0]

  useEffect(() => {
    if (!isOpen) return undefined
    const closeOnOutsideClick = (event) => {
      if (!rootRef.current?.contains(event.target)) setIsOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [isOpen])

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') {
      setIsOpen(false)
      triggerRef.current?.focus()
      return
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return
    const items = [...(rootRef.current?.querySelectorAll('[role="menuitemradio"]') || [])]
    if (!items.length) return
    event.preventDefault()
    const currentIndex = items.indexOf(document.activeElement)
    const nextIndex = currentIndex < 0
      ? event.key === 'ArrowDown' ? 0 : items.length - 1
      : event.key === 'ArrowDown'
        ? (currentIndex + 1) % items.length
        : (currentIndex - 1 + items.length) % items.length
    items[nextIndex].focus()
  }

  return <div className={`history-select ${isOpen ? 'is-open' : ''}`} ref={rootRef} onKeyDown={handleKeyDown}>
    <span id={labelId}>{label}</span>
    <button ref={triggerRef} type="button" className="history-select-trigger" aria-haspopup="menu" aria-expanded={isOpen} aria-controls={`${labelId}-menu`} aria-label={`${label}: ${selectedOption?.label}`} onClick={() => setIsOpen((open) => !open)}>
      {selectedOption?.label}<ChevronDown size={16} aria-hidden="true" />
    </button>
    {isOpen && <div className="history-select-menu" id={`${labelId}-menu`} role="menu" aria-labelledby={labelId}>
      {options.map((option) => <button key={option.value} type="button" role="menuitemradio" aria-checked={value === option.value} className={value === option.value ? 'history-select-option selected' : 'history-select-option'} onClick={() => { onChange(option.value); setIsOpen(false); triggerRef.current?.focus() }}>
        <span>{option.label}</span>{value === option.value && <Check size={15} aria-hidden="true" />}
      </button>)}
    </div>}
  </div>
}

export default function ReportHistory() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [reports, setReports] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [fileType, setFileType] = useState('all')
  const [processingStatus, setProcessingStatus] = useState('all')
  const [sort, setSort] = useState('uploaded-newest')
  const [busyReportId, setBusyReportId] = useState(null)
  const [actionError, setActionError] = useState('')
  const [reportToDelete, setReportToDelete] = useState(null)
  const [deleteError, setDeleteError] = useState('')

  const loadReports = useCallback(async () => {
    setIsLoading(true)
    setError('')
    try {
      const response = await listLabReports()
      setReports(Array.isArray(response) ? response : [])
    } catch (requestError) {
      setError(getLabReportError(requestError))
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => { loadReports() }, [loadReports])

  useEffect(() => {
    if (!reportToDelete) return undefined
    const closeOnEscape = (event) => {
      if (event.key === 'Escape' && busyReportId !== reportToDelete.id) {
        setReportToDelete(null)
        setDeleteError('')
      }
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [reportToDelete, busyReportId])

  const fileTypes = useMemo(() => [...new Set(reports.map((report) => report.file_type).filter(Boolean))].sort(), [reports])
  const statuses = useMemo(() => [...new Set(reports.map((report) => report.processing_status).filter(Boolean))].sort(), [reports])
  const visibleReports = useMemo(() => {
    const filtered = reports.filter((report) => {
      const matchesName = String(report.original_filename || '').toLowerCase().includes(query.trim().toLowerCase())
      const matchesType = fileType === 'all' || report.file_type === fileType
      const matchesStatus = processingStatus === 'all' || report.processing_status === processingStatus
      return matchesName && matchesType && matchesStatus
    })
    const [field, direction] = sort.split('-')
    return filtered.sort((first, second) => {
      const firstDate = dateValue(field === 'report' ? first.report_date : first.created_at)
      const secondDate = dateValue(field === 'report' ? second.report_date : second.created_at)
      if (firstDate === null && secondDate === null) return 0
      if (firstDate === null) return 1
      if (secondDate === null) return -1
      return direction === 'newest' ? secondDate - firstDate : firstDate - secondDate
    })
  }, [reports, query, fileType, processingStatus, sort])

  const signOut = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  const downloadReport = async (report) => {
    setActionError('')
    setBusyReportId(report.id)
    try {
      await downloadLabReport(report.id, report.original_filename)
    } catch (requestError) {
      setActionError(getLabReportError(requestError))
    } finally {
      setBusyReportId(null)
    }
  }

  const confirmDelete = async () => {
    if (!reportToDelete) return
    const report = reportToDelete
    setDeleteError('')
    setBusyReportId(report.id)
    try {
      await deleteLabReport(report.id)
      setReports((current) => current.filter((item) => item.id !== report.id))
      setReportToDelete(null)
    } catch (requestError) {
      setDeleteError(getLabReportError(requestError))
    } finally {
      setBusyReportId(null)
    }
  }

  return <AppShell user={user} onLogout={signOut}>
    <div className="page-heading history-heading">
      <div><p className="eyebrow">YOUR REPORTS</p><h1>Report History</h1><p className="supporting-text">Review and manage your uploaded laboratory reports.</p></div>
      <Link to="/lab-reports" className="button button-primary"><FileText size={17} /> Upload New Report</Link>
    </div>

    {actionError && <p className="history-error" role="alert">{actionError}</p>}
    <section className="history-panel" aria-label="Report history">
      <div className="history-toolbar">
        <label className="history-search"><Search size={17} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search reports" aria-label="Search reports by filename" /></label>
        <HistorySelect label="File format" value={fileType} options={[{ value: 'all', label: 'All formats' }, ...fileTypes.map((type) => ({ value: type, label: type.toUpperCase() }))]} onChange={setFileType} />
        <HistorySelect label="Status" value={processingStatus} options={[{ value: 'all', label: 'All statuses' }, ...statuses.map((status) => ({ value: status, label: status.replace(/_/g, ' ') }))]} onChange={setProcessingStatus} />
        <HistorySelect label="Sort by" value={sort} options={[{ value: 'uploaded-newest', label: 'Upload date (newest)' }, { value: 'uploaded-oldest', label: 'Upload date (oldest)' }, { value: 'report-newest', label: 'Report date (newest)' }, { value: 'report-oldest', label: 'Report date (oldest)' }]} onChange={setSort} />
      </div>

      {isLoading
        ? <div className="history-skeleton-list" aria-label="Loading reports"><span /><span /><span /></div>
        : error
          ? <div className="history-empty-state"><p role="alert">{error}</p><button className="button button-secondary" type="button" onClick={loadReports}>Try again</button></div>
          : reports.length === 0
            ? <div className="history-empty-state"><span className="history-empty-icon"><FileText size={24} /></span><h2>No reports yet</h2><p>Upload a laboratory report to see it here.</p><Link className="button button-primary" to="/lab-reports">Upload a Report</Link></div>
            : visibleReports.length === 0
              ? <div className="history-empty-state"><h2>No matching reports</h2><p>Try changing your search or filters.</p></div>
              : <div className="history-list">{visibleReports.map((report) => <article className="history-report" key={report.id}>
                <span className="history-report-icon"><FileText size={21} /></span>
                <div className="history-report-main">
                  <Link to={`/lab-reports/${report.id}`} className="history-report-name">{report.original_filename || 'Untitled report'}</Link>
                  <div className="history-report-meta"><span>{String(report.file_type || 'File').toUpperCase()}</span><span><CalendarDays size={14} /> Report date: {displayDate(report.report_date)}</span><span>Uploaded: {displayDate(report.created_at)}</span><span>{Array.isArray(report.parameters) ? report.parameters.length : 0} parameters</span></div>
                </div>
                <span className={`history-status ${statusClass(report.processing_status)}`}>{String(report.processing_status || 'unknown').replace(/_/g, ' ')}</span>
                <div className="history-report-actions">
                  <Link to={`/lab-reports/${report.id}`} className="history-view-link">View report</Link>
                  <button type="button" onClick={() => downloadReport(report)} disabled={busyReportId === report.id} aria-label={`Download ${report.original_filename}`} title="Download original"><Download size={17} /></button>
                  <button type="button" className="history-delete-button" onClick={() => { setDeleteError(''); setReportToDelete(report) }} disabled={busyReportId === report.id} aria-label={`Delete ${report.original_filename}`} title="Delete report"><Trash2 size={17} /></button>
                </div>
              </article>)}</div>}
    </section>
    {reportToDelete && <div className="history-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && busyReportId !== reportToDelete.id) setReportToDelete(null) }}>
      <section className="history-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-report-title" aria-describedby="delete-report-description">
        <span className="history-dialog-icon"><Trash2 size={20} /></span>
        <h2 id="delete-report-title">Delete this report?</h2>
        <p id="delete-report-description">“{reportToDelete.original_filename}” and its analysis will be permanently removed.</p>
        {deleteError && <p className="history-dialog-error" role="alert">{deleteError}</p>}
        <div className="history-dialog-actions"><button type="button" className="button button-secondary" onClick={() => { setReportToDelete(null); setDeleteError('') }} disabled={busyReportId === reportToDelete.id}>Cancel</button><button type="button" className="button history-confirm-delete" onClick={confirmDelete} disabled={busyReportId === reportToDelete.id}>{busyReportId === reportToDelete.id ? 'Deleting…' : 'Delete Report'}</button></div>
      </section>
    </div>}
  </AppShell>
}
