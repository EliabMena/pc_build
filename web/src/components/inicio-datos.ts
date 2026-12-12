import { useQuery } from '@tanstack/react-query'
import { desenvolver } from '../api/errors'
import { listarComponentes, obtenerVistaPreviaConfiguracion } from '../api/server'
import { CATEGORIAS } from '../lib/categories'

/** Una muestra por categoría; los totales y módulos siempre vienen de la API. */
export function useInicioDatos() {
  return useQuery({
    queryKey: ['inicio-catalogo'],
    queryFn: async () => {
      const paginas = await Promise.all(CATEGORIAS.map(async (categoria) => ({
        categoria,
        pagina: desenvolver(await listarComponentes({ data: { category: categoria.id, page: 1, page_size: 1 } })),
      })))
      const muestra = paginas.flatMap(({ pagina }) => pagina.items)
      const vista = muestra.length === 0 ? null : desenvolver(await obtenerVistaPreviaConfiguracion({
        data: muestra.map((pieza) => ({ component_id: pieza.id, category: pieza.category, quantity: 1 })),
      }))
      return { paginas, muestra, piezas: vista?.components ?? [], total: paginas.reduce((total, { pagina }) => total + pagina.total, 0) }
    },
  })
}
