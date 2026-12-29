import { AccessLayout } from '../components/AccessLayout'
import { isSupabaseConfigured, supabaseConfigProblem } from '../lib/supabase'

/** Pantalla de estado: aparece cuando falta o está mal la configuración de Supabase. */
export function StatusPage() {
  return (
    <AccessLayout>
      <div className="access-status">
        <h1>Estado del portal</h1>
        <p className="muted">Consulta la configuración necesaria para habilitar el acceso.</p>
        <dl className="access-status-list">
          <div>
            <dt>Aplicación</dt>
            <dd><span className="dot ok" aria-hidden="true" />En línea</dd>
          </div>
          <div>
            <dt>Supabase</dt>
            <dd>
              <span className={`dot ${isSupabaseConfigured ? 'ok' : 'bad'}`} aria-hidden="true" />
              {isSupabaseConfigured ? 'Configurado' : 'Sin configurar'}
            </dd>
          </div>
        </dl>
        {supabaseConfigProblem && <p className="access-status-note" role="alert">{supabaseConfigProblem}</p>}
      </div>
    </AccessLayout>
  )
}
