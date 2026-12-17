import { describe, expect, it } from 'vitest'

/**
 * Alt + teclado numérico abre el mismo acceso rápido que Alt + la fila de números (falla del 16 dic
 * 2026: «solo reaccionan con los números del teclado alfanumérico y no con el numérico»).
 */
function tecla(code: string, modificadores: Partial<Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>> = {}) {
    return { code, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, ...modificadores }
}

describe('numeroAccesoNumpad', () => {
    it('Alt+Numpad1…9 da el número del acceso', () => {
        for (let numero = 1; numero <= ACCESOS_CON_ATAJO; numero++) {
            expect(numeroAccesoNumpad(tecla(`Numpad${numero}`))).toBe(numero)
        }
    })

    it('va por la tecla física: con Bloq Num apagado también (el code no cambia)', () => {
        const evento = new KeyboardEvent('keydown', { code: 'Numpad1', key: 'End', altKey: true })
        expect(numeroAccesoNumpad(evento)).toBe(1)
    })

    it('sin Alt, o con Ctrl, ⌘ o Mayús, no es el atajo', () => {
        expect(numeroAccesoNumpad(tecla('Numpad2', { altKey: false }))).toBeNull()
        expect(numeroAccesoNumpad(tecla('Numpad2', { ctrlKey: true }))).toBeNull()
        expect(numeroAccesoNumpad(tecla('Numpad2', { metaKey: true }))).toBeNull()
        expect(numeroAccesoNumpad(tecla('Numpad2', { shiftKey: true }))).toBeNull()
    })

    it('Numpad0, el punto y la fila de números no son de este atajo', () => {
        expect(numeroAccesoNumpad(tecla('Numpad0'))).toBeNull()
        expect(numeroAccesoNumpad(tecla('NumpadDecimal'))).toBeNull()
        expect(numeroAccesoNumpad(tecla('NumpadEnter'))).toBeNull()
        // Alt+Digit1 lo atiende `defineShortcuts` (`alt_1`), no esta función.
        expect(numeroAccesoNumpad(tecla('Digit1'))).toBeNull()
    })
})
