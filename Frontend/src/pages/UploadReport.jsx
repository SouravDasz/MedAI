import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, CalendarDays, Check, CheckCircle2, ChevronDown, CircleAlert, Clock3, Download, FileText, FlaskConical, Info, Lightbulb, Microscope, Search, ShieldAlert, Upload, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { AppShell } from './Dashboard'
import { downloadLabReport, getLabReportError, uploadLabReport } from '../api/labReports'
import { useAuth } from '../context/AuthContext'
import medaiIcon from '../assets/medai-icon.svg'
import './UploadReport.css'

const MAX_FILE_SIZE = 10 * 1024 * 1024
const ACCEPTED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png']
const ACCEPTED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png']
const STATUS_MESSAGES = [
  'Uploading your report...',
  'Extracting text from your document...',
  'Analyzing laboratory measurements...',
  'Preparing your report...',
]

function validateFile(file) {
  if (!file) return 'Choose a PDF, JPG, or PNG report to continue.'
  if (file.size > MAX_FILE_SIZE) return 'File size must not exceed 10 MB.'

  const extension = `.${file.name.split('.').pop().toLowerCase()}`
  if (!ACCEPTED_EXTENSIONS.includes(extension) || (file.type && !ACCEPTED_MIME_TYPES.includes(file.type))) {
    return 'Unsupported file type. Please choose a PDF, JPG, or PNG file.'
  }
  return ''
}

function formatFileSize(size) {
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} KB`
  return `${(size / (1024 * 1024)).toFixed(2)} MB`
}

function formatValue(value) {
  return value === null || value === undefined || value === '' ? 'Not provided' : String(value)
}

function formatReportDate(value) {
  if (!value) return 'Not provided'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function formatMeasurement(value) {
  if (value === null || value === undefined || value === '') return 'Not provided'
  const raw = String(value).trim()
  const match = raw.match(/^([+-]?)(\d+)(?:\.(\d+))?$/)
  if (!match) return raw
  const [, sign, integer, fraction = ''] = match
  const trimmedFraction = fraction.replace(/0+$/, '')
  const groupedInteger = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${sign}${groupedInteger}${trimmedFraction ? `.${trimmedFraction}` : ''}`
}

function getStatusClass(status) {
  const value = (status || 'unknown').toLowerCase().replace(/[\s-]+/g, '_')
  if (['normal', 'high', 'low', 'needs_review', 'unknown'].includes(value)) return value
  return 'unknown'
}

function getNumericValue(value) {
  if (value === null || value === undefined || value === '') return null
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : null
}

function getParameterCounts(parameters) {
  return parameters.reduce((counts, parameter) => {
    const status = getStatusClass(parameter.status)
    if (status === 'normal') counts.normal += 1
    if (status === 'low' || status === 'high') counts.outside += 1
    if (status === 'needs_review') counts.review += 1
    return counts
  }, { normal: 0, outside: 0, review: 0 })
}

function getVisualization(parameter) {
  const value = getNumericValue(parameter.measured_value)
  const minimum = getNumericValue(parameter.reference_min)
  const maximum = getNumericValue(parameter.reference_max)
  if (value === null) return { kind: 'unavailable', message: 'A numeric measured value is unavailable.' }

  const hasMinimum = minimum !== null
  const hasMaximum = maximum !== null
  if (hasMinimum && hasMaximum) {
    if (maximum <= minimum) return { kind: 'unavailable', message: 'The supplied reference limits do not define a visual range.' }
    const interval = maximum - minimum
    if (!Number.isFinite(interval)) return { kind: 'unavailable', message: 'The supplied reference limits cannot be visualized.' }
    const padding = Math.max(interval * 0.3, Math.abs(minimum) * 0.03, Math.abs(maximum) * 0.03, 0.1)
    const scaleMinimum = Math.min(minimum - padding, value < minimum ? value - padding * 0.15 : minimum - padding)
    const scaleMaximum = Math.max(maximum + padding, value > maximum ? value + padding * 0.15 : maximum + padding)
    const scale = scaleMaximum - scaleMinimum
    if (!Number.isFinite(scale) || scale <= 0) return { kind: 'unavailable', message: 'The supplied reference limits cannot be visualized.' }
    return {
      kind: 'bounded',
      minimum: formatMeasurement(parameter.reference_min),
      maximum: formatMeasurement(parameter.reference_max),
      left: ((minimum - scaleMinimum) / scale) * 100,
      width: ((maximum - minimum) / scale) * 100,
      marker: ((value - scaleMinimum) / scale) * 100,
    }
  }

  if (hasMinimum || hasMaximum) {
    const threshold = hasMinimum ? minimum : maximum
    const distance = Math.max(Math.abs(value - threshold), Math.abs(threshold) * 0.25, 1)
    const padding = distance * 0.25
    const scaleMinimum = hasMinimum ? Math.min(threshold - distance * 0.5, value - padding) : Math.min(threshold - distance, value - padding)
    const scaleMaximum = hasMinimum ? Math.max(threshold + distance, value + padding) : Math.max(threshold + distance * 0.5, value + padding)
    const scale = scaleMaximum - scaleMinimum
    if (!Number.isFinite(scale) || scale <= 0) return { kind: 'unavailable', message: 'The supplied reference limit cannot be visualized.' }
    return {
      kind: hasMinimum ? 'minimum' : 'maximum',
      threshold: formatMeasurement(threshold),
      left: hasMinimum ? ((threshold - scaleMinimum) / scale) * 100 : 0,
      width: hasMinimum ? 100 - ((threshold - scaleMinimum) / scale) * 100 : ((threshold - scaleMinimum) / scale) * 100,
      marker: ((value - scaleMinimum) / scale) * 100,
    }
  }

  return {
    kind: 'unavailable',
    message: parameter.reference_range_text
      ? `Reference range unavailable for visualization. Provided range note: ${parameter.reference_range_text}`
      : 'Reference range unavailable.',
  }
}

function RangeVisualization({ parameter }) {
  const visualization = getVisualization(parameter)
  const unit = parameter.unit ? ` ${parameter.unit}` : ''

  if (visualization.kind === 'unavailable') {
    return <div className="range-unavailable"><Info size={16} /><span>{visualization.message}</span></div>
  }

  const marker = Math.max(3, Math.min(97, visualization.marker))
  const referenceStyle = { left: `${visualization.left}%`, width: `${visualization.width}%` }
  const markerStyle = { left: `${marker}%` }
  const isOneSided = visualization.kind !== 'bounded'

  return <div className="parameter-visualization">
    <div className="range-track-wrap">
      <div className={`range-track ${isOneSided ? 'range-track-open' : ''}`}>
        {isOneSided
          ? visualization.kind === 'minimum'
            ? <><span className="range-zone range-zone-outside range-zone-start" style={{ left: 0, width: `${visualization.left}%` }} /><span className="range-zone range-zone-open" style={{ left: `${visualization.left}%`, width: `${visualization.width}%` }} /></>
            : <><span className="range-zone range-zone-open" style={{ left: 0, width: `${visualization.width}%` }} /><span className="range-zone range-zone-outside range-zone-end" style={{ left: `${visualization.width}%`, width: `${100 - visualization.width}%` }} /></>
          : <><span className="range-zone range-zone-outside range-zone-start" style={{ left: 0, width: `${visualization.left}%` }} /><span className="range-zone range-zone-reference" style={referenceStyle} /><span className="range-zone range-zone-outside range-zone-end" style={{ left: `${visualization.left + visualization.width}%`, width: `${100 - visualization.left - visualization.width}%` }} /></>}
        <span className="range-marker" style={markerStyle} />
      </div>
    </div>
    {visualization.kind === 'bounded'
      ? <div className="range-labels"><span>{visualization.minimum}{unit}</span><span className="range-label-center">Reference interval</span><span>{visualization.maximum}{unit}</span></div>
      : <div className="range-labels range-labels-open"><span>{visualization.kind === 'minimum' ? `Below ${visualization.threshold}${unit}` : 'Lower limit unavailable'}</span><span>{visualization.kind === 'minimum' ? 'Upper limit unavailable' : `Above ${visualization.threshold}${unit}`}</span></div>}
    {isOneSided && <p className="range-open-note">Only a {visualization.kind === 'minimum' ? 'minimum' : 'maximum'} reference limit was supplied; the full reference range is unavailable.</p>}
  </div>
}

function ParameterCard({ parameter }) {
  const statusClass = getStatusClass(parameter.status)
  const statusLabel = statusClass.replace(/_/g, ' ')
  const minimum = getNumericValue(parameter.reference_min)
  const maximum = getNumericValue(parameter.reference_max)
  const hasCompleteRange = minimum !== null && maximum !== null
  const hasOneSidedLimit = (minimum !== null) !== (maximum !== null)
  const referenceLabel = hasCompleteRange
    ? `${formatMeasurement(parameter.reference_min)}–${formatMeasurement(parameter.reference_max)}${parameter.unit ? ` ${parameter.unit}` : ''}`
    : hasOneSidedLimit
      ? parameter.reference_range_text || `${minimum !== null ? 'Minimum' : 'Maximum'} ${formatMeasurement(minimum !== null ? parameter.reference_min : parameter.reference_max)}${parameter.unit ? ` ${parameter.unit}` : ''}`
      : 'Reference range unavailable'
  const explanation = {
    normal: 'The reported value is within the reference interval supplied with this result.',
    low: 'The reported value is below the reference limit supplied with this result.',
    high: 'The reported value is above the reference limit supplied with this result.',
    needs_review: 'This result was marked for review in the analysis response.',
    unknown: 'A status could not be determined from the information supplied with this result.',
  }[statusClass]

  return <article className={`analytics-parameter-card parameter-tone-${statusClass}`}>
    <div className="analytics-parameter-heading">
      <h3>{formatValue(parameter.parameter_name)}</h3>
      <span className={`analytics-status status-${statusClass}`}>{statusLabel}</span>
    </div>
    <div className="analytics-measurement">
      <span className="measurement-value">{formatMeasurement(parameter.measured_value)}</span>
      {parameter.unit && <span className="measurement-unit">{parameter.unit}</span>}
    </div>
    <RangeVisualization parameter={parameter} />
    <div className="analytics-reference-copy">
      <span>Reference range</span>
      <strong>{referenceLabel}</strong>
      {!hasCompleteRange && <small>{hasOneSidedLimit ? 'Full reference range unavailable; only one numeric limit was supplied.' : parameter.reference_range_text ? `Numeric reference limits unavailable. Provided note: ${parameter.reference_range_text}` : 'No numeric reference limits were returned.'}</small>}
    </div>
    <details className="parameter-know-more">
      <summary>Know more <ChevronDown size={16} /></summary>
      <p>{explanation} No additional parameter-specific explanation is included in this report.</p>
    </details>
  </article>
}

export function ReportResults({ report, onDownload, isDownloading = false }) {
  const parameters = Array.isArray(report.parameters) ? report.parameters : []
  const suggestions = Array.isArray(report.suggestions)
    ? report.suggestions.filter((suggestion) => typeof suggestion === 'string' && suggestion.trim())
    : []
  const summary = typeof report.summary === 'string' ? report.summary.trim() : ''
  const counts = getParameterCounts(parameters)
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const filters = [
    { key: 'all', label: 'All', count: parameters.length },
    { key: 'normal', label: 'Normal', count: counts.normal },
    { key: 'low', label: 'Low', count: parameters.filter((parameter) => getStatusClass(parameter.status) === 'low').length },
    { key: 'high', label: 'High', count: parameters.filter((parameter) => getStatusClass(parameter.status) === 'high').length },
    { key: 'needs_review', label: 'Needs Review', count: counts.review },
  ]
  const visibleParameters = parameters.filter((parameter) => {
    const matchesStatus = filter === 'all' || getStatusClass(parameter.status) === filter
    const matchesSearch = String(parameter.parameter_name || '').toLowerCase().includes(search.trim().toLowerCase())
    return matchesStatus && matchesSearch
  })

  return <section className="report-results" aria-live="polite">
    <section className="report-summary" aria-label="Report information">
      <div className="report-summary-title"><span className="report-summary-icon"><FileText size={20} /></span><div><p className="summary-kicker">REPORT SUMMARY</p><h2>{formatValue(report.original_filename)}</h2></div>{onDownload && <button type="button" className="report-download-button" onClick={onDownload} disabled={isDownloading}><Download size={15} /> {isDownloading ? 'Preparing...' : 'Download original'}</button>}</div>
      <div className="report-summary-items">
        <div className="report-summary-item"><CalendarDays size={17} /><span><small>Report date</small><strong>{formatReportDate(report.report_date)}</strong></span></div>
        <div className="report-summary-item"><Clock3 size={17} /><span><small>Uploaded</small><strong>{formatReportDate(report.created_at)}</strong></span></div>
        <div className="report-summary-item"><CheckCircle2 size={17} /><span><small>Processing status</small><strong>{formatValue(report.processing_status)}</strong></span></div>
        <div className="report-summary-item"><FileText size={17} /><span><small>File type</small><strong>{formatValue(report.file_type).toUpperCase()}</strong></span></div>
        <div className="report-summary-item"><Microscope size={17} /><span><small>Report type</small><strong>{formatValue(report.report_type)}</strong></span></div>
      </div>
    </section>

    <section className="analysis-overview" aria-label="Analysis overview">
      <article className="overview-card overview-normal"><span className="overview-icon"><Check size={19} /></span><strong>{counts.normal}</strong><span>Within Range</span></article>
      <article className="overview-card overview-outside"><span className="overview-icon"><CircleAlert size={19} /></span><strong>{counts.outside}</strong><span>Outside Range</span></article>
      <article className="overview-card overview-review"><span className="overview-icon"><ShieldAlert size={19} /></span><strong>{counts.review}</strong><span>Needs Review</span></article>
      <article className="overview-card overview-total"><span className="overview-icon"><Microscope size={19} /></span><strong>{parameters.length}</strong><span>Total Parameters</span></article>
    </section>

    <section className="report-ai-insights" aria-labelledby="report-insights-title">
      <div className="report-insights-header">
        <div className="report-insight-heading"><span className="report-insight-icon"><Info size={18} /></span><div><p className="summary-kicker">AI-GENERATED FOR THIS REPORT</p><h2 id="report-insights-title">Report Insights</h2></div></div>
        <div className="report-insight-highlights" aria-label="Parameter status highlights">
          <span className="insight-highlight-positive"><CheckCircle2 size={15} /> {counts.normal} within range</span>
          <span className="insight-highlight-negative"><CircleAlert size={15} /> {counts.outside} outside range</span>
          <span className="insight-highlight-review"><ShieldAlert size={15} /> {counts.review} needs review</span>
        </div>
      </div>
      <div className="report-insights-content">
        <article className="report-ai-summary" aria-labelledby="ai-summary-title">
          <h3 id="ai-summary-title">AI Report Summary</h3>
          {summary ? <p className="report-ai-summary-text">{summary}</p> : <p className="report-insight-empty">No AI summary was returned for this report.</p>}
        </article>
        <article className="report-ai-suggestions" aria-labelledby="ai-suggestions-title">
          <h3 id="ai-suggestions-title"><Lightbulb size={17} /> AI Suggestions</h3>
          {suggestions.length > 0
            ? <ul>{suggestions.map((suggestion, index) => <li key={`${index}-${suggestion}`}><span className="suggestion-bullet" aria-hidden="true" /><span>{suggestion}</span></li>)}</ul>
            : <p className="report-insight-empty">No suggestions were returned for this report.</p>}
        </article>
      </div>
    </section>

    <section className="analytics-parameters">
      <div className="analytics-section-heading"><div><p className="eyebrow">MEASUREMENT DETAILS</p><h2>Laboratory Parameters</h2><p>Values and reference intervals as returned for this report.</p></div></div>
      <div className="parameter-toolbar">
        <div className="parameter-filters" role="group" aria-label="Filter parameters by status">{filters.map((item) => <button key={item.key} type="button" className={filter === item.key ? 'parameter-filter active' : 'parameter-filter'} onClick={() => setFilter(item.key)}>{item.label}<span>{item.count}</span></button>)}</div>
        <label className="parameter-search"><Search size={17} /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search parameters" aria-label="Search parameters by name" /></label>
      </div>
      {parameters.length === 0
        ? <p className="analytics-empty-state">No laboratory parameters were included in the response.</p>
        : visibleParameters.length === 0
          ? <p className="analytics-empty-state">No parameters match this filter or search.</p>
          : <div className="analytics-parameter-grid">{visibleParameters.map((parameter, index) => <ParameterCard key={parameter.id ?? `${parameter.parameter_name}-${index}`} parameter={parameter} />)}</div>}
    </section>
    <p className="report-disclaimer">Laboratory results are displayed as returned by the analysis. This information is for reference only and is not a substitute for professional medical advice.</p>
  </section>
}

export default function UploadReport() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const fileInput = useRef(null)
  const [file, setFile] = useState(null)
  const [error, setError] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [statusIndex, setStatusIndex] = useState(0)
  const [report, setReport] = useState(null)
  const [downloadError, setDownloadError] = useState('')
  const [isDownloading, setIsDownloading] = useState(false)

  useEffect(() => {
    if (!isUploading) return undefined
    const interval = window.setInterval(() => {
      setStatusIndex((current) => (current + 1) % STATUS_MESSAGES.length)
    }, 2600)
    return () => window.clearInterval(interval)
  }, [isUploading])

  const signOut = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  const chooseFile = (selectedFile) => {
    const validationError = validateFile(selectedFile)
    setError(validationError)
    if (validationError) {
      setFile(null)
      return
    }
    setFile(selectedFile)
    setReport(null)
  }

  const submit = async (event) => {
    event.preventDefault()
    if (isUploading) return
    const validationError = validateFile(file)
    if (validationError) {
      setError(validationError)
      return
    }

    setError('')
    setStatusIndex(0)
    setIsUploading(true)
    try {
      const result = await uploadLabReport(file)
      setReport(result)
    } catch (requestError) {
      setError(getLabReportError(requestError))
    } finally {
      setIsUploading(false)
    }
  }

  const resetForAnotherReport = () => {
    setReport(null)
    setError('')
    setDownloadError('')
    setFile(null)
    if (fileInput.current) fileInput.current.value = ''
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
    <div className="page-heading report-page-heading">
      <div><p className="report-heading-eyebrow"><img src={medaiIcon} alt="MedAI" /> <span>HEALTH ANALYTICS</span></p><h1>Lab Report Analysis</h1><p className="supporting-text">Understand your laboratory measurements through visual analysis.</p></div>
      <div className="report-heading-actions"><Link to="/dashboard" className="report-back-link"><ArrowLeft size={17} /> Back to Dashboard</Link>{report && <button className="button button-primary report-another-action" type="button" onClick={resetForAnotherReport}><Upload size={16} /> Analyze Another Report</button>}</div>
    </div>

    {report
      ? <>{downloadError && <p className="report-error" role="alert">{downloadError}</p>}<ReportResults report={report} onDownload={downloadOriginal} isDownloading={isDownloading} /></>
      : <section className="report-upload-panel">
        {isUploading ? <div className="report-processing" role="status" aria-live="polite">
          <div className="processing-icon"><FlaskConical size={30} /></div>
          <p className="eyebrow">Please wait</p>
          <h2>Analyzing your report</h2>
          <p className="processing-file">{file?.name}</p>
          <div className="processing-orbit" aria-hidden="true"><span /><span /><span /></div>
          <div className="processing-progress" aria-hidden="true"><span /></div>
          <p className="processing-status">{STATUS_MESSAGES[statusIndex]}</p>
          <p className="processing-note">This may take a few moments. Please keep this page open.</p>
        </div> : <form onSubmit={submit} noValidate>
          <div className={`report-dropzone ${isDragging ? 'is-dragging' : ''} ${file ? 'has-file' : ''}`}
            onDragOver={(event) => { event.preventDefault(); setIsDragging(true) }}
            onDragLeave={(event) => { event.preventDefault(); setIsDragging(false) }}
            onDrop={(event) => {
              event.preventDefault()
              setIsDragging(false)
              chooseFile(event.dataTransfer.files?.[0])
            }}>
            <input ref={fileInput} id="report-file" className="report-file-input" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(event) => chooseFile(event.target.files?.[0])} />
            {file ? <><div className="dropzone-icon"><FileText size={25} /></div><h2>{file.name}</h2><p>{formatFileSize(file.size)} · Ready to upload</p><button className="report-remove-file" type="button" onClick={() => { setFile(null); if (fileInput.current) fileInput.current.value = '' }} aria-label="Remove selected file"><X size={16} /> Remove</button></>
              : <><div className="dropzone-icon"><Upload size={25} /></div><h2>Choose a report to analyze</h2><p>Drag and drop your file here, or browse to select it.</p><label htmlFor="report-file" className="button button-primary report-browse-button">Browse files</label><span className="report-file-hint">PDF, JPG, or PNG · Maximum 10 MB</span></>}
          </div>
          {error && <p className="report-error" role="alert">{error}</p>}
          <button className="button button-primary report-submit-button" type="submit" disabled={!file || isUploading}><FlaskConical size={18} /> Upload &amp; Analyze</button>
        </form>}
      </section>}
  </AppShell>
}
