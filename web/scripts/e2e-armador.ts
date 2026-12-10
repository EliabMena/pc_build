/**
 * Runner de las pruebas Playwright del armador (ui-review).
 *
 * Por defecto no usa Docker ni la base real: arranca una API simulada aislada,
 * una web local con `API_URL` apuntando a esa API y Playwright en una carpeta
 * temporal. No agrega dependencias al proyecto ni escribe en PostgreSQL.
 *
 * Uso:
 *   bun scripts/e2e-armador.ts
 *   bun scripts/e2e-armador.ts --project=escritorio
 *   E2E_BASE_URL=http://localhost:3001 bun scripts/e2e-armador.ts
 *   E2E_API_URL=http://127.0.0.1:8080 bun scripts/e2e-armador.ts
 */
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { iniciarApiSimulada } from './mock-api-armador'

const raizWeb = dirname(import.meta.dir)
const destino = join(tmpdir(), 'pc-builder-e2e')
const cli = join(destino, 'node_modules', 'playwright', 'cli.js')
const puertoWeb = Number(process.env['E2E_WEB_PORT'] ?? 3011)

async function ejecutar(comando: string[], variables: Record<string, string> = {}) {
  const proceso = Bun.spawn({
    cmd: comando,
    cwd: destino,
    env: { ...process.env, ...variables },
    stdout: 'inherit',
    stderr: 'inherit',
  })
  const codigo = await proceso.exited
  if (codigo !== 0) {
    process.exit(codigo)
  }
}

async function esperarWeb(url: string) {
  const limite = Date.now() + 30_000
  while (Date.now() < limite) {
    try {
      const respuesta = await fetch(url)
      if (respuesta.ok) {
        return
      }
    } catch {
      // La web todavía no escucha; se reintenta hasta el límite.
    }
    await Bun.sleep(250)
  }
  throw new Error(`La web no respondió en ${url}`)
}

await mkdir(destino, { recursive: true })
await writeFile(
  join(destino, 'package.json'),
  `${JSON.stringify({ type: 'module' }, null, 2)}\n`,
)
for (const archivo of await readdir(join(raizWeb, 'e2e'))) {
  await copyFile(join(raizWeb, 'e2e', archivo), join(destino, archivo))
}

if (!existsSync(cli)) {
  console.log(`Instalando Playwright temporal en ${destino}`)
  await ejecutar(['bun', 'add', 'playwright@1.65.2'])
}
await ejecutar(['bun', cli, 'install', 'chromium'])

let apiSimulada: ReturnType<typeof iniciarApiSimulada> | null = null
let web: ReturnType<typeof Bun.spawn> | null = null

try {
  let base = process.env['E2E_BASE_URL']
  if (base === undefined) {
    let apiUrl = process.env['E2E_API_URL']
    if (apiUrl === undefined) {
      apiSimulada = iniciarApiSimulada()
      apiUrl = `http://127.0.0.1:${apiSimulada.port}`
      console.log(`API simulada en ${apiUrl}`)
    }
    base = `http://localhost:${puertoWeb}`
    console.log(`Web de prueba en ${base} (API_URL=${apiUrl})`)
    web = Bun.spawn({
      cmd: [
        'bun',
        join(raizWeb, 'node_modules', 'vite', 'bin', 'vite.js'),
        'dev',
        '--port',
        String(puertoWeb),
        '--strictPort',
        '--bypass-lock',
      ],
      cwd: raizWeb,
      env: { ...process.env, API_URL: apiUrl },
      stdout: 'inherit',
      stderr: 'inherit',
    })
    await esperarWeb(`${base}/armador`)
  }

  const argumentos = process.argv.slice(2)
  await ejecutar(
    ['bun', cli, 'test', `--config=${join(destino, 'playwright.config.ts')}`, ...argumentos],
    { BASE_URL: base },
  )
} finally {
  web?.kill()
  apiSimulada?.stop()
}
