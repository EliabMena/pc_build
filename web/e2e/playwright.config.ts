import { defineConfig, devices } from 'playwright/test'

/**
 * Pruebas de navegador del armador (ui-review).
 *
 * El runner vive fuera del repo: `bun scripts/e2e-armador.ts` prepara una
 * instalación temporal de Playwright y copia estas pruebas allí. Así el
 * proyecto no suma dependencias ni lockfile.
 */
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.e2e.ts',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  use: {
    baseURL: process.env['BASE_URL'] ?? 'http://localhost:3001',
    trace: 'off',
    video: 'off',
    launchOptions: {
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  projects: [
    {
      name: 'escritorio',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } },
    },
    {
      name: 'escritorio-compacto',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1024, height: 900 } },
    },
    {
      name: 'movil',
      use: { ...devices['Pixel 7'] },
    },
  ],
})
