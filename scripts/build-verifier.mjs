// Ejecutar desde la raíz después de build-setup.mjs.
import { readFileSync, writeFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const db = new PGlite()
const read = path => readFileSync(path, 'utf8')
const stub = read('tests/helpers.ts').split('export const AUTH_STUB = `')[1].split('`')[0]
await db.exec(stub)
await db.exec(read('supabase/setup_completo.sql'))
const catalog = `
select 'tabla '||tablename as objeto from pg_tables where schemaname='public' and rowsecurity
union all select 'columna '||table_name||'.'||column_name||' '||udt_name from information_schema.columns where table_schema='public'
union all select 'índice '||indexname from pg_indexes where schemaname='public'
union all select 'restricción '||relname||'.'||conname from pg_constraint join pg_class on pg_class.oid=conrelid where connamespace='public'::regnamespace and convalidated
union all select 'política '||schemaname||'.'||tablename||'.'||policyname from pg_policies where schemaname in ('public','storage')
union all select 'trigger '||relname||'.'||tgname from pg_trigger join pg_class on pg_class.oid=tgrelid where not tgisinternal and tgenabled<>'D' and relnamespace in ('public'::regnamespace,'auth'::regnamespace)
union all select 'función '||proname||'('||oidvectortypes(proargtypes)||') '||
  has_function_privilege('anon',oid,'execute')::int||has_function_privilege('authenticated',oid,'execute')::int
  from pg_proc where pronamespace='public'::regnamespace and prokind='f'`
const expected = (await db.query(catalog)).rows.map(r => r.objeto).sort()
const marker = '-- 7) Inventario generado'
const sql = read('supabase/verificar.sql').split(marker)[0].trimEnd() + `

${marker} con scripts/build-verifier.mjs. Debe devolver cero filas.
-- En las funciones los dos dígitos indican ejecución por anon y authenticated.
with actual as (${catalog}
), esperado as (select jsonb_array_elements_text($objects$${JSON.stringify(expected,null,1)}$objects$::jsonb) as objeto)
select objeto from esperado except select objeto from actual order by 1;

-- 8) Migraciones 36 y 37, MFA, permisos y relaciones entre empresas. Se espera true y tres ceros.
select public.operations_ready() as disponible,
 (select count(*) from public.qss_orders o join public.work_requests w on w.id=o.work_request_id where o.tenant_id<>w.tenant_id) as ordenes_cruzadas,
 (select count(*) from public.work_requests w join public.external_companies c on c.id=w.external_company_id where w.tenant_id<>c.tenant_id) as trabajos_cruzados,
 (select count(*) from public.external_documents d join public.external_companies c on c.id=d.external_company_id where d.tenant_id<>c.tenant_id) as documentos_cruzados;
`
await db.exec(sql)
writeFileSync('supabase/verificar.sql', sql)
await db.close()
