import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const permissionsPolicyHeaders = {
  'Permissions-Policy': 'geolocation=(self)',
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    headers: permissionsPolicyHeaders,
  },
  preview: {
    headers: permissionsPolicyHeaders,
  },
})
