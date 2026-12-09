// Comprueba que AAA_PPP_KEY descifra secretos reales de la base restaurada (los que cifra
// apps/api/app/shared/cifrado.ts: formato v1.<iv>.<tag>.<datos>, AES-256-GCM).
//
//   verificar_clave.mjs < valores.txt        un valor cifrado por línea; la clave va en AAA_PPP_KEY
//   verificar_clave.mjs --solo-formato       solo valida que AAA_PPP_KEY exista y sea de 32 bytes
//
// Códigos de salida: 0 todo descifra · 1 algún valor no descifra (clave distinta) ·
// 3 AAA_PPP_KEY falta o no tiene 32 bytes en base64 · 4 no había ningún valor v1 para probar.
// Nunca imprime la clave ni los valores.
import { createDecipheriv } from 'node:crypto'
import { readFileSync } from 'node:fs'

const clave = Buffer.from(process.env.AAA_PPP_KEY ?? '', 'base64')
if (!process.env.AAA_PPP_KEY || clave.length !== 32) {
    console.error('AAA_PPP_KEY falta o no tiene 32 bytes en base64')
    process.exit(3)
}
if (process.argv.includes('--solo-formato')) process.exit(0)

let probados = 0
let fallidos = 0
for (const linea of readFileSync(0, 'utf8').split('\n')) {
    const valor = linea.trim()
    if (!valor.startsWith('v1.')) continue
    const partes = valor.split('.')
    probados++
    try {
        if (partes.length !== 4) throw new Error('formato')
        const iv = Buffer.from(partes[1], 'base64url')
        const tag = Buffer.from(partes[2], 'base64url')
        const decipher = createDecipheriv('aes-256-gcm', clave, iv)
        decipher.setAuthTag(tag)
        decipher.update(Buffer.from(partes[3], 'base64url'))
        decipher.final()
    } catch {
        fallidos++
    }
}
if (probados === 0) {
    console.error('sin valores cifrados para probar')
    process.exit(4)
}
console.log(`${probados - fallidos}/${probados}`)
process.exit(fallidos === 0 ? 0 : 1)
