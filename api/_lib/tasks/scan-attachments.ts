import type { VercelRequest, VercelResponse } from '../http-types.js'
import { isAuthorizedCron } from '../cron.js'
import { adminClient } from '../stripe.js'

/** El motor privado recibe los bytes, sin nombres ni datos de usuario. */
export async function scan(file: Blob, url: string, token: string): Promise<boolean> {
  if (new URL(url).protocol !== 'https:' || !token || !file.size || file.size > 10485760) throw new Error('Configuración de análisis inválida')
  const reply = await fetch(url, {
    method: 'POST', redirect: 'error', body: file, signal: AbortSignal.timeout(12000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/octet-stream' },
  })
  if (!reply.ok) throw new Error('Motor no disponible')
  const result = await reply.json()
  if (typeof result?.clean !== 'boolean') throw new Error('Respuesta inválida')
  return result.clean
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store')
  if (!isAuthorizedCron(req.headers.authorization, process.env.CRON_SECRET)) return void res.status(401).json({ ok: false })
  const admin = adminClient()
  const { SCANNER_URL: url, SCANNER_TOKEN: token } = process.env
  if (!admin || !url || !token) return void res.status(503).json({ ok: false })
  const deadline = Date.now() + 38000
  const { data, error } = await admin.rpc('scan_pending')
  if (error) return void res.status(503).json({ ok: false })
  let scanned = 0, blocked = 0, failed = 0
  for (const row of data ?? []) {
    if (Date.now() >= deadline) break
    try {
      const file = await admin.storage.from('attachments').download(row.name)
      if (!file.data) throw new Error('Descarga fallida')
      const clean = await scan(file.data, url, token)
      const saved = await admin.rpc('scan_finish', { p_id: row.id, p_name: row.name, p_clean: clean })
      if (saved.error) throw new Error('No se guardó el resultado')
      scanned++
      if (!clean) blocked++
    } catch {
      failed++
    }
  }
  res.status(failed ? 503 : 200).json({ ok: !failed, scanned, blocked, failed })
}
