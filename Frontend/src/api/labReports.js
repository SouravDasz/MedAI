import api from './axios'

export async function uploadLabReport(file) {
  const formData = new FormData()
  formData.append('file', file)

  const response = await api.post('/lab_reports/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })

  return response.data
}

export async function listLabReports() {
  const response = await api.get('/lab_reports/')
  return response.data
}

export async function getLabReport(reportId) {
  const response = await api.get(`/lab_reports/${reportId}`)
  return response.data
}

export async function deleteLabReport(reportId) {
  const response = await api.delete(`/lab_reports/${reportId}`)
  return response.data
}

export async function downloadLabReport(reportId, filename) {
  const response = await api.get(`/lab_reports/${reportId}/download`, {
    responseType: 'blob',
  })
  const url = window.URL.createObjectURL(response.data)
  const link = document.createElement('a')
  link.href = url
  link.download = filename || 'lab-report'
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => window.URL.revokeObjectURL(url), 0)
}

export function getLabReportError(error) {
  const detail = error.response?.data?.detail
  if (Array.isArray(detail)) return detail.map((item) => item.msg).join(', ')
  return detail || error.response?.data?.message || error.message || 'Unable to analyze this report. Please try again.'
}
