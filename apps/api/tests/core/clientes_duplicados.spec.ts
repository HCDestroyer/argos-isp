import { test } from '@japa/runner'
import { estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearEmpresaFila, crearServicioFila } from '#tests/core/fabricas'
import { verificadorNit } from '#core/nit_cui'
import { tokenIris } from '#tests/core/ayudas_iris_0100'

/**
 * «Posibles duplicados» en `GET /clientes` (respuesta 4 del PM, 3 dic 2026): los clientes con el mismo DPI
 * (CUI) o NIT, agrupados. Solo lectura: nunca los une.
 */

/** CUI de 13 dígitos con departamento 01 y municipio 01 (estructura del RENAP), único por corrida. */
function cuiAleatorio(): string {
    return `${String(Math.floor(100_000_000 + Math.random() * 899_999_999))}0101`
}

/** NIT válido (cuerpo de 8 dígitos y su verificador), único por corrida. */
function nitAleatorio(): string {
    const cuerpo = String(Math.floor(10_000_000 + Math.random() * 89_999_999))
    return `${cuerpo}${verificadorNit(cuerpo)}`
}

type Fila = { id: number; duplicado?: { grupo_id: number; clientes: number[] } }

test.group('Clientes · posibles duplicados', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('agrupa el mismo NIT (con o sin guion) y el mismo DPI; deja fuera CF y los únicos', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['soporte'])
        const marca = unico('Dup').replace('-', '')
        const nit = nitAleatorio()
        const conGuion = `${nit.slice(0, -1)}-${nit.slice(-1)}`
        const cui = cuiAleatorio()
        const a = await crearClienteFila({ nombre: `${marca} A`, nit_cui: nit })
        const b = await crearClienteFila({ nombre: `${marca} B`, nit_cui: conGuion })
        const c = await crearClienteFila({ nombre: `${marca} C`, nit_cui: cui })
        const d = await crearClienteFila({ nombre: `${marca} D`, nit_cui: cui })
        await crearClienteFila({ nombre: `${marca} E`, nit_cui: nitAleatorio() })
        await crearClienteFila({ nombre: `${marca} F`, nit_cui: 'CF' })
        await crearClienteFila({ nombre: `${marca} G`, nit_cui: 'CF' })

        const r = await estado(
            client.get('/api/v1/clientes').qs({ q: marca, posibles_duplicados: true }).bearerToken(token),
            200,
        )
        const filas = r.body().data as Fila[]
        assert.deepEqual(
            filas.map((f) => f.id),
            [a, b, c, d],
        )
        assert.deepEqual(filas[0]!.duplicado, { grupo_id: a, clientes: [a, b] })
        assert.deepEqual(filas[1]!.duplicado, { grupo_id: a, clientes: [a, b] })
        assert.deepEqual(filas[2]!.duplicado, { grupo_id: c, clientes: [c, d] })
        assert.isNull(r.body().nextCursor)

        // sin el filtro, la fila no lleva `duplicado`
        const normal = await estado(client.get('/api/v1/clientes').qs({ q: marca }).bearerToken(token), 200)
        assert.lengthOf(normal.body().data, 7)
        assert.notProperty(normal.body().data[0], 'duplicado')
    })

    test('pagina por cursor sin partir ni repetir los grupos', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['soporte'])
        const marca = unico('DupPag').replace('-', '')
        const nit1 = nitAleatorio()
        const nit2 = nitAleatorio()
        const ids = [
            await crearClienteFila({ nombre: `${marca} 1`, nit_cui: nit1 }),
            await crearClienteFila({ nombre: `${marca} 2`, nit_cui: nit2 }),
            await crearClienteFila({ nombre: `${marca} 3`, nit_cui: nit1 }),
            await crearClienteFila({ nombre: `${marca} 4`, nit_cui: nit2 }),
            await crearClienteFila({ nombre: `${marca} 5`, nit_cui: nit1 }),
        ]
        const vistos: Fila[] = []
        let cursor: string | null = null
        let paginas = 0
        do {
            const qs: Record<string, unknown> = { q: marca, posibles_duplicados: true, limit: 2 }
            if (cursor) qs.cursor = cursor
            const r = await estado(client.get('/api/v1/clientes').qs(qs).bearerToken(token), 200)
            vistos.push(...(r.body().data as Fila[]))
            cursor = r.body().nextCursor
            paginas++
        } while (cursor && paginas < 10)
        assert.equal(paginas, 3)
        // grupo de nit1 (id menor ids[0]) completo, luego el de nit2
        assert.deepEqual(
            vistos.map((f) => f.id),
            [ids[0], ids[2], ids[4], ids[1], ids[3]],
        )
        assert.deepEqual(vistos[3]!.duplicado, { grupo_id: ids[1]!, clientes: [ids[1]!, ids[3]!] })

        await estado(
            client
                .get('/api/v1/clientes')
                .qs({ posibles_duplicados: true, cursor: Buffer.from('[5]').toString('base64url') })
                .bearerToken(token),
            422,
        )
    })

    test('por empresa: cuenta solo los clientes de la empresa activa (y los que aún no tienen servicios)', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const marca = unico('DupEmp').replace('-', '')
        const otra = await crearEmpresaFila()
        const nit = nitAleatorio()
        const enPrincipal = await crearClienteFila({ nombre: `${marca} P`, nit_cui: nit })
        const enOtra = await crearClienteFila({ nombre: `${marca} O`, nit_cui: nit })
        await crearServicioFila({ cliente_id: enPrincipal, empresa_id: 1 })
        await crearServicioFila({ cliente_id: enOtra, empresa_id: otra })

        const ver = (cabecera: number | null) => {
            const p = client
                .get('/api/v1/clientes')
                .qs({ q: marca, posibles_duplicados: true })
                .bearerToken(token)
            if (cabecera !== null) p.header('X-Empresa-Id', String(cabecera))
            return estado(p, 200)
        }
        const soloPrincipal = await ver(1)
        const soloOtra = await ver(otra)
        assert.lengthOf(soloPrincipal.body().data, 0)
        assert.lengthOf(soloOtra.body().data, 0)

        // un tercero sin servicios lo ven las dos empresas: ahora sí hay grupo en la principal
        const sinServicios = await crearClienteFila({ nombre: `${marca} S`, nit_cui: nit })
        const conTercero = await ver(1)
        const principal = conTercero.body().data as Fila[]
        assert.deepEqual(
            principal.map((f) => f.id),
            [enPrincipal, sinServicios],
        )

        const todas = await estado(
            client
                .get('/api/v1/clientes')
                .qs({ q: marca, posibles_duplicados: true, empresas: 'todas' })
                .bearerToken(token),
            200,
        )
        assert.deepEqual(
            (todas.body().data as Fila[]).map((f) => f.id),
            [enPrincipal, enOtra, sinServicios],
        )
    })

    test('el token de Iris no compara documentos: 422', async ({ client }) => {
        const iris = await tokenIris()
        await estado(client.get('/api/v1/clientes').qs({ posibles_duplicados: true }).bearerToken(iris), 422)
    })
})
