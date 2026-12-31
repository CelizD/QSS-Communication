import type { VercelRequest, VercelResponse } from './_lib/http-types.js'
import { adminClient } from './_lib/stripe.js'
import { isAuthorizedCron } from './_lib/cron.js'
import { createMailer } from './_lib/mail.js'
import { parseKey } from './_lib/crypto.js'
import { resolveAppUrl } from './_lib/mail.js'

/** La clave de servicio no puede ser la publicable/anon: con esa, RLS esconde todo y los permisos fallan. */
function serviceRoleKind(k: string | undefined): string {
  if (!k) return 'missing'
  if (k.startsWith('sb_secret_')) return 'secret'
  if (k.startsWith('sb_publishable_')) return 'publishable (incorrecta)'
  try {
    const role = JSON.parse(Buffer.from(k.split('.')[1] ?? '', 'base64url').toString('utf8')).role
    return role === 'service_role' ? 'service_role' : `${String(role)} (incorrecta)`
  } catch {
    return 'desconocida'
  }
}

/** Verificación de salud para el despliegue. No expone secretos, solo si están definidos. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store')
  const supabaseUrl = Boolean(process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL)
  const serviceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)
  const kind = serviceRoleKind(process.env.SUPABASE_SERVICE_ROLE_KEY)
  const cronSecret = Boolean(process.env.CRON_SECRET && process.env.CRON_SECRET.length >= 16)
  const ok = supabaseUrl && serviceRole && (kind === 'service_role' || kind === 'secret') && cronSecret
  if (req.query?.deep === '1') {
    if (!isAuthorizedCron(req.headers.authorization, process.env.CRON_SECRET)) return res.status(401).json({ ok: false })
    let database = false
    try {
      const reply = await adminClient()?.rpc('operations_ready').abortSignal(AbortSignal.timeout(5000))
      database = reply?.data === true && !reply.error
    } catch { /* dependencia no disponible */ }
    const checks = {
      database, mail: Boolean(createMailer(process.env) && resolveAppUrl(process.env.APP_URL)),
      push: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT),
      qss: Boolean(parseKey(process.env.INTEGRATION_ENCRYPTION_KEY)),
      scanner: Boolean(process.env.SCANNER_URL && process.env.SCANNER_TOKEN),
    }
    const ready = ok && Object.values(checks).every(Boolean)
    return res.status(ready ? 200 : 503).json({ ok: ready, checks })
  }
  res.status(ok ? 200 : 503).json({
    ok,
    service: 'qss-communication',
    config: {
      supabaseUrl,
      serviceRole,
      serviceRoleKind: kind,
      stripe: Boolean(process.env.STRIPE_SECRET_KEY),
      // Válidas (no solo definidas): las que hacen falta para conectar QSS.
      encryptionKeyValid: parseKey(process.env.INTEGRATION_ENCRYPTION_KEY) !== null,
      appUrlValid: resolveAppUrl(process.env.APP_URL) !== null,
      cronSecret,
    },
  })
}
