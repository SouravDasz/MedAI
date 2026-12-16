import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, FileText } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { downloadLabReport, getLabReport, getLabReportError } from '../api/labReports'
import { useAuth } from '../context/AuthContext'
import { AppShell } from './Dashboard'
import { ReportResults } from './UploadReport'
import './ReportHistory.css'

export default function ReportDetails() {
  const { reportId } = useParams()
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [report, setReport] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [downloadError, setDownloadError] = useState('')
  const [isDownloading, setIsDownloading] = useState(false)

  const loadReport = useCallback(async () => {
    setIsLoading(true)
    setError('')
    try {
      const response = await getLabReport(reportId)
      setReport(response)
    } catch (requestError) {
      setError(getLabReportError(requestError))
    } finally {
      setIsLoading(false)
    }
  }, [reportId])

  useEffect(() => { loadReport() }, [loadReport])

  const signOut = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  const downloadOriginal = async () => {
    setDownloadError('')
    setIsDownloading(true)
    try {
      await downloadLabReport(report.id, report.original_filename)
    } catch (requestError) {
      setDownloadError(getLabReportError(requestError))
    } finally {
      setIsDownloading(false)
    }
  }

  return <AppShell user={user} onLogout={signOut}>
    <div className="page-heading history-heading">
      <div><p className="eyebrow">HEALTH ANALYTICS</p><h1>Report Analysis</h1><p className="supporting-text">Report details and extracted laboratory measurements.</p></div>
      <Link to="/lab-reports/history" className="history-back-link"><ArrowLeft size={17} /> Back to Report History</Link>
    </div>
    {isLoading
      ? <div className="history-skeleton-list" aria-label="Loading report"><span /><span /></div>
      : error
        ? <div className="history-empty-state"><p role="alert">{error}</p><div className="history-empty-actions"><button className="button button-secondary" type="button" onClick={loadReport}>Try again</button><Link className="button button-primary" to="/lab-reports/history">Report History</Link></div></div>
        : report && <div className="history-detail-content">
          {downloadError && <p className="history-error" role="alert">{downloadError}</p>}
          <ReportResults report={report} onDownload={downloadOriginal} isDownloading={isDownloading} />
          <div className="history-detail-actions"><Link to="/lab-reports" className="button button-primary"><FileText size={17} /> Upload Another Report</Link></div>
        </div>}
  </AppShell>
}
