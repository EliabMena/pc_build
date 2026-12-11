import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
} from '@tanstack/react-router'
import { SiteFooter } from '../components/site-footer'
import { SiteHeader } from '../components/site-header'
import { claseBotonPrimario, claseContenedor } from '../components/ui'
import { APP_NAME } from '../config'
import { themeInitScript } from '../lib/theme'
import appCss from '../styles.css?url'

interface RouterContext {
  queryClient: QueryClient
}

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: APP_NAME },
      {
        name: 'description',
        content: 'Arma tu PC, revisa compatibilidad y comparte la configuración sin cuenta.',
      },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
    scripts: [{ children: themeInitScript() }],
  }),
  shellComponent: RootDocument,
  component: RootLayout,
  notFoundComponent: NoEncontrado,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}

function RootLayout() {
  const { queryClient } = Route.useRouteContext()

  return (
    <QueryClientProvider client={queryClient}>
      <div className="flex min-h-screen flex-col">
        <a
          href="#contenido"
          className="sr-only focus:not-sr-only focus:fixed focus:inline-flex focus:min-h-11 focus:items-center focus:top-gutter-md focus:left-gutter-md focus:z-50 focus:rounded focus:bg-primary focus:px-gutter-lg focus:py-gutter-sm focus:text-label-lg focus:text-on-primary print:hidden"
        >
          Saltar al contenido
        </a>
        <SiteHeader />
        <main id="contenido" className={`${claseContenedor} flex-1 py-gutter-lg md:py-gutter-xl`}>
          <Outlet />
        </main>
        <SiteFooter />
      </div>
    </QueryClientProvider>
  )
}

function NoEncontrado() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-start gap-gutter-md py-section">
      <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
        Error 404
      </p>
      <h1 className="text-headline-lg-mobile text-on-surface md:text-headline-lg">
        No encontramos esta página
      </h1>
      <p className="text-body-md text-on-surface-variant">
        Puede que el enlace esté incompleto o que la página ya no exista.
      </p>
      <Link to="/" className={claseBotonPrimario}>
        Volver al inicio
      </Link>
    </div>
  )
}
