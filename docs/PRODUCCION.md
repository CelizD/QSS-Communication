# Cierre de producción (F18)

Las pruebas locales y el inventario de base de datos se complementan con pruebas reales de entrega, restauración y facturación.

## 1. Base de datos (Supabase)
- [ ] Ejecutar todas las migraciones en orden (1 a 37, o `supabase/setup_completo.sql` en un proyecto nuevo) y `notify pgrst, 'reload schema';`.
- [ ] `supabase/verificar.sql`: 56 tablas, 4 buckets privados, solo las 6 funciones anónimas esperadas, y la comprobación 6 (pre-request `enforce_mfa`) devuelve 1 fila.
- [ ] Auth: activar TOTP (MFA); Site URL y Redirect URLs = dominio real (necesario para recuperar contraseña); plantilla de correo de recuperación; política de contraseña ≥ 10; activar protección contra contraseñas filtradas si el plan lo permite.
- [ ] Backups automáticos activos (probar una restauración).

## 2. Vercel
- [ ] Variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (públicas); `SUPABASE_SERVICE_ROLE_KEY`, `INTEGRATION_ENCRYPTION_KEY` (64 hex, sin comillas ni espacios), `CRON_SECRET`, `APP_URL`, Stripe y Resend (solo aquí, nunca en el chat ni en `VITE_`).
- [ ] `node scripts/smoke.mjs https://TU-DOMINIO` sin fallas (solo lectura; para probar los crons pasa `CRON_SECRET=... node scripts/smoke.mjs https://TU-DOMINIO --run-crons`); `/api/health` responde `200` con todo en verde.

## 2b. Soporte unificado con QSS (puente)
- [ ] Unir en QSS la rama `claude/communication-support-bridge` y ejecutar su migración `1731700000042_communication_support_bridge.sql`.
- [ ] En QSS (backend) y en Communication (Vercel) la **misma** variable `COMMUNICATION_BRIDGE_SECRET`: mínimo 32 caracteres aleatorios, solo en esos formularios, nunca en el chat.
- [ ] En Communication: `QSS_SUPPORT_URL` = dirección https de la API de QSS (sin barra final).
- [ ] Ejecutar las migraciones 23 a 37 de Communication.
- [ ] Prueba: pedir soporte desde Communication → aparece en la bandeja de QSS Staff con origen «communication»; responder desde Staff → la respuesta aparece en la pestaña «Soporte».

## 3. Pruebas manuales con servicios reales
| Prueba | Resultado esperado |
|---|---|
| Registro + correo de confirmación | Llega y permite entrar |
| Olvidé mi contraseña | Correo → pantalla de nueva contraseña → entra; las otras sesiones se cierran |
| Activar 2FA y entrar de nuevo | Pide código; sin él no se ven datos |
| Dos empresas con datos distintos | Cada una ve solo lo suyo (técnico externo y personal) |
| Subir PDF/foto/XML a documento, evidencia y adjunto | Se sube, se descarga con enlace firmado; >10 MB y tipos no permitidos se rechazan |
| Checkout y portal de Stripe en modo prueba + webhook | El plan cambia; firma inválida da 400 |
| Invitación por Resend | Correo con enlace correcto |
| Conectar QSS (clave API + webhook) y «Sincronizar ahora» | Órdenes aparecen; 12 sincronizaciones/10 min máximo |
| Notificaciones push | Llegan en celular con la app instalada |
| Cron semanal `retention` | Responde `ok` y `files` con conteos |
| Celular real (iOS y Android) | Sin desbordes, QR y cámara funcionan |

## 4. Legal y negocio
- [ ] `VITE_LEGAL_ENTITY`, `VITE_LEGAL_ADDRESS`, `VITE_LEGAL_EMAIL` y revisión legal de términos y privacidad.
- [ ] Dominio propio, Stripe en modo real, plan de precios por «externos activos».

## 5. Límites conocidos
- Sin códigos de respaldo de 2FA: un operador elimina el factor para recuperar la cuenta.
- Sin antivirus en archivos: solo tipo, tamaño y extensión validados.
- Nombre del producto sin cambiar («QSS Communication»); decisión del dueño.
- Limitación de frecuencia depende de la base de datos; si falla, deja pasar y registra.

## Control de despliegue F18

1. Para una base existente aplica únicamente las migraciones pendientes. La 37 añade reserva y cursor por conexión, índice del historial y reintentos push por dispositivo. Para regenerar el instalador y el inventario ejecuta `node scripts/build-setup.mjs` y `node scripts/build-verifier.mjs`. En el verificador, la consulta 7 debe quedar vacía y la 8 debe devolver verdadero y tres ceros. Se compara estructura y permisos, no el historial de la CLI si la instalación se hizo por SQL Editor.
2. En GitHub usa `main` como rama predeterminada y de producción en Vercel. Protege `main` contra borrado y force push y exige el control `verify`. Configura los secretos de Actions `APP_URL` (origen HTTPS de la aplicación) y `CRON_SECRET` (el valor de Vercel, mínimo 16 caracteres). El cron programado usa el workflow de la rama predeterminada.
3. Ejecuta `node scripts/check-cron.mjs` y tras desplegar `node scripts/smoke.mjs https://qssc.vorantheus.com`. Comprueba `GET /api/health?deep=1` con el bearer del cron. Verifica conexión con Supabase y configuración local de las integraciones. Confirma por separado la recepción de correo y push, y ejecuta Tareas frecuentes manualmente desde Actions.
4. QSS debe devolver un arreglo completo o páginas con `items` o `data`, y `nextCursor` o `next_cursor`. Se pasa el cursor opaco como parámetro `cursor`. Una página confirmada queda guardada aunque se agote el presupuesto. Tras una interrupción la reserva vence en un minuto. Al terminar se inicia una reconciliación completa en el próximo ciclo. El PUT de proveedores representa una foto completa. Valida con QSS su capacidad para aceptar más de 500 y el soporte de `Idempotency-Key` en comentarios. Sin soporte remoto no hay garantía de entrega única ante pérdida de respuesta.

### Cuarentena del bucket attachments

Usa un motor privado autorizado para procesar los documentos. Configura `SCANNER_URL` HTTPS y `SCANNER_TOKEN` en el servidor. El servicio recibe POST binario hasta 10 MiB con bearer y responde en menos de 12 segundos con JSON `{"clean":true}` o `{"clean":false}`. No registres el contenido. Comprueba ambos veredictos en staging antes de ejecutar una vez `supabase/attachments_quarantine.sql` con permisos de propietario. Se mantiene separado de la instalación general para evitar bloquear archivos antes de contar con el motor.

La política restringe las lecturas de objetos existentes y nuevos hasta su aprobación. No concedas UPDATE ni sobrescritura de objetos a usuarios. Revoca enlaces previos o espera su caducidad. El cron `scan-attachments` evalúa hasta 25 por ejecución. Ante errores mantiene la cuarentena y falla. Revisa `qssc_scan.results` como administrador para investigar bloqueos. No habilita análisis de avatares, documentos ni evidencias de campo.
