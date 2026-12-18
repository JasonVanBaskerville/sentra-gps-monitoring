import { generateKeyPairSync } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: {
  subject: { type: 'string' },
  output: { type: 'string', default: '.dev.vars.push' }
} })
if (!values.subject || !/^mailto:[^\s@=]+@[^\s@=]+\.[^\s@=]+$/.test(values.subject)) {
  console.error('Gunakan --subject mailto:admin@domain-anda.id dan --output .dev.vars.push')
  process.exit(1)
}
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const priv = privateKey.export({ format: 'jwk' })
const pub = publicKey.export({ format: 'jwk' })
const raw = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, 'base64url'), Buffer.from(pub.y, 'base64url')])
const config = ['VAPID_SUBJECT=' + values.subject, 'VAPID_PUBLIC_KEY=' + raw.toString('base64url'),
  'VAPID_PRIVATE_KEY=' + priv.d, ''].join('\n')
await writeFile(values.output, config, { flag: 'wx', mode: 0o600 })
console.log('Konfigurasi VAPID tersimpan di ' + values.output + '. Simpan sebagai rahasia.')

