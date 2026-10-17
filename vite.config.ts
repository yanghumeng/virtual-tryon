import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { reconstructApi } from './server/api'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react(), reconstructApi(env)],
    server: {
      host: true,
      port: 5173,
    },
    preview: {
      host: true,
      port: 4173,
    },
  }
})
