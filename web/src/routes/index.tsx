import { useEffect } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { Consulta, EstadoVacio } from '../components/data-state'
import { Icono } from '../components/icon'
import { useInicioDatos } from '../components/inicio-datos'
import { claseBotonPrimario, claseEnlaceSecundario } from '../components/ui'
import { CATEGORIAS } from '../lib/categories'
import { InicioModelo } from '../visor/inicio-modelo'

export const Route = createFileRoute('/')({ component: Inicio })

function Inicio() {
  const catalogo = useInicioDatos()
  useEffect(() => {
    // Adelanta el módulo pesado mientras la API obtiene la muestra del catálogo.
    void import('../visor/inicio-modelo-3d').catch(() => {})
  }, [])
  return (
    <div className="border border-outline-variant">
      <h1 className="overflow-hidden border-b border-outline-variant px-gutter-md py-gutter-lg text-display-xl-mobile uppercase lg:text-display-xl">
        Tu PC.<br className="lg:hidden" /> Pieza por pieza.
      </h1>
      <section aria-label="Arma y explora" className="border-b border-outline-variant">
        {(catalogo.isPending || catalogo.isError || catalogo.data?.total === 0) && <Introduccion />}
          <Consulta consulta={catalogo} mensajeCarga="Cargando catálogo y modelos…">
            {(datos) => datos.total === 0 ? (
              <EstadoVacio titulo="Todavía no hay piezas cargadas" detalle="El catálogo está vacío. Vuelve cuando se haya cargado el dataset." />
            ) : <InicioModelo introduccion={<Introduccion />} piezas={datos.piezas} total={datos.total} categorias={datos.paginas.filter(({ pagina }) => pagina.total > 0).length} />}
          </Consulta>
      </section>
      <section aria-labelledby="categorias">
        <h2 id="categorias" className="sr-only">Explora por categoría</h2>
        <ul className="grid grid-cols-2 bg-accent text-on-accent sm:grid-cols-4 lg:grid-cols-8">
          {CATEGORIAS.map((categoria, indice) => (
            <li key={categoria.id} className="border-b border-r border-on-accent">
              <Link to="/catalogo" search={{ categoria: categoria.id }} className="flex min-h-32 flex-col justify-between gap-gutter-sm p-gutter-md hover:bg-on-accent hover:text-accent focus-visible:outline-on-accent">
                <span className="flex justify-between font-mono text-mono-sm"><span>{String(indice + 1).padStart(2, '0')}</span><Icono nombre={categoria.icono} /></span>
                <span className="text-label-sm uppercase">{categoria.nombre}</span>
                <span className="font-mono text-mono-sm tabular-nums">{catalogo.isError ? 'No disponible' : catalogo.data === undefined ? 'Cargando…' : `${catalogo.data.paginas[indice]?.pagina.total.toLocaleString('es')} piezas`}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section className="grid border-b border-outline-variant lg:grid-cols-12" aria-labelledby="herramientas">
        <div className="border-b border-outline-variant p-gutter-lg lg:col-span-3 lg:border-r lg:border-b-0">
          <h2 id="herramientas" className="text-headline-md">Antes de decidir.</h2>
          <p className="mt-gutter-sm text-body-sm text-on-surface-variant">Resultados de la API. Fuentes: dataset.</p>
        </div>
        <div className="lg:col-span-9">
          {([
            ['/fps', 'Simular FPS', 'Consulta rangos estimados por juego y su confianza.'],
            ['/comparar', 'Comparar configuraciones', 'Revisa diferencias y costo-beneficio.'],
            ['/dashboard', 'Consultar dashboard', 'Explora los datos agregados de uso.'],
          ] as const).map(([to, titulo, detalle]) => <Link key={to} to={to} className="flex min-h-20 items-center justify-between gap-gutter-md border-b border-outline-variant px-gutter-lg py-gutter-md last:border-b-0 hover:bg-inverse-surface hover:text-inverse-on-surface">
            <span><span className="block text-title-md">{titulo}</span><span className="text-body-sm">{detalle}</span></span><Icono nombre="arrowRight" />
          </Link>)}
        </div>
      </section>
      <section className="grid lg:grid-cols-12" aria-labelledby="lectura">
        <div className="border-b border-outline-variant p-gutter-lg lg:col-span-3 lg:border-r lg:border-b-0">
          <h2 id="lectura" className="text-title-md">Cómo leer los resultados</h2>
          <p className="mt-gutter-sm text-body-sm text-on-surface-variant">Un modelo 3D representa un tipo de pieza. No demuestra compatibilidad.</p>
        </div>
        <div className="p-gutter-lg lg:col-span-9">
          <ul className="grid gap-gutter-md sm:grid-cols-2">
            {([
              ['error', 'Error', 'Una regla detectó un conflicto entre piezas.', 'border-error bg-error-container text-on-error-container'],
              ['warning', 'Advertencia', 'Hay una condición que conviene revisar.', 'border-warning bg-warning-container text-on-warning-container'],
              ['info', 'Información', 'Una observación para entender tu configuración.', 'border-info bg-info-container text-on-info-container'],
              ['help', 'No verificable', 'Faltan datos. No significa compatible.', 'border-dashed border-unverified bg-unverified-container text-on-unverified-container'],
            ] as const).map(([icono, etiqueta, texto, clase]) => <li key={etiqueta} className={`border p-gutter-md ${clase}`}><h3 className="flex items-center gap-gutter-sm text-label-lg"><Icono nombre={icono} />{etiqueta}</h3><p className="mt-gutter-xs text-body-sm">{texto}</p></li>)}
          </ul>
          <p className="mt-gutter-lg border-t-2 border-outline pt-gutter-md text-body-sm"><strong>FPS estimados.</strong> Siempre como rango y con confianza alta, media o baja. Sin información suficiente se muestra «sin datos suficientes».</p>
          <p className="mt-gutter-sm text-body-sm text-on-surface-variant">Los valores son aproximados y provienen de datasets públicos.</p>
        </div>
      </section>
    </div>
  )
}

function Introduccion() {
  return <div className="relative z-10 order-2 flex flex-col justify-between gap-gutter-xl border-b border-outline-variant bg-surface p-gutter-lg lg:order-1 lg:col-span-3 lg:row-span-2 lg:border-r lg:border-b-0">
    <div>
      <h2 className="text-headline-md">Elige. Monta.<br />Comprueba.</h2>
      <p className="mt-gutter-md text-body-md text-on-surface-variant">Explora piezas reales del catálogo. Revisa compatibilidad y consumo antes de guardar tu configuración.</p>
      <Link to="/armador" className={`${claseBotonPrimario} mt-gutter-lg w-full`}>Empezar a armar <Icono nombre="arrowRight" /></Link>
      <Link to="/catalogo" search={{ categoria: 'cpu' }} className={`${claseEnlaceSecundario} mt-gutter-sm`}>Explorar catálogo</Link>
    </div>
    <p className="border-t border-outline-variant pt-gutter-md text-body-sm text-on-surface-variant">Sin cuenta. Guarda y comparte tu PC con un enlace.</p>
  </div>
}
