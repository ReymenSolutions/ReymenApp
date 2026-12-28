# Entrega autorizada por el usuario — 4 diciembre 2026

El usuario solicita pasar los cambios de TEST a producción e incluir el usuario/cliente actualizado de Taller Wolf. Esto autoriza la entrega; las notas históricas «solo TEST» no sustituyen esta instrucción. No autoriza copiar bases completas ni sustituir datos reales por ejercicios de prueba.

## Código

PR a main: Workshop, sitio v8, Lealtad y SmartCard incluidos en la rama codex/workshop-wolf-site-crm. Se integra main conservando el distintivo oficial de Google Wallet. El index antiguo de la raíz de sites/taller-wolf no se publica: la fuente y la raíz servida son herramientas/ y v8/.

La CI debe aprobar sobre el candidato final. El script deploy/update.sh realiza respaldo antes de migraciones Prisma y comprueba /api/health. Existen migraciones adicionales de SmartCard en Supabase, independientes de Prisma: revisar smartcard-public/supabase/migrations/20261204120001_premium_theme_accents.sql y 20261204120002_taller_wolf_template.sql para el despliegue de ese servicio. No fingir que actualizar App aplica esas migraciones externas.

## Usuario y organización Wolf

Después de actualizar producción desde main:

```bash
sudo bash /home/emilianorm/reymen-ai-ops-preview/deploy/promote-wolf-profile.sh
sudo bash /home/emilianorm/reymen-ai-ops-preview/deploy/promote-wolf-profile.sh --apply
```

La primera orden compara sin escribir. La segunda repite validación, respalda producción y transfiere en transacción el perfil del slug exacto taller-wolf: nombre, industria, logo, zona horaria; nombres, roles, imagen, idioma/tema y estado de sus usuarios; módulos activos. Rechaza SUPER_ADMIN, IDs distintos y cuentas pertenecientes a otra organización. No toca Stripe, precios comerciales, claves de integración, clientes del CRM, órdenes, caja, visitas ni canjes. No cambia contraseñas, MFA o sesiones de cuentas ya existentes en producción. Las cuentas nuevas conservan el hash de acceso del usuario autorizado, sin exponerlo en consola; el JSON temporal privado se elimina al salir. No se copian claves de n8n: una organización nueva recibe una independiente.

Requisitos: contenedores test y prod encendidos; imagen reymen-ai-ops-migrator creada por update.sh; main en el checkout de producción y compose local existente. Si el perfil entra en conflicto, el script se detiene sin escribir. El script no puede validar desde Cloud los registros del VPS. Pruebas unitarias cubren preview sin escrituras, conservación de credenciales/billing y conflicto de ID; no equivalen a un ensayo de transferencia de bases reales.

## VPS y sitio público

Actualizar App no despliega automáticamente el contenedor estático Wolf ni SmartCard público. La configuración versionada del sitio actualmente es de TEST (upstream reymen-test-app y noindex). NO copiar esa configuración a tallerwolf.com: enviaría formularios a TEST. Revisar el compose local del VPS y el servicio público real antes de reemplazarlo; configurar upstream único de producción, volumen v8/, dominio/TLS y WORKSHOP_WOLF_SITE_ORIGIN y WORKSHOP_WOLF_ORG_ID de producción.

No clonar .env.test sobre producción. Los tres planes de lealtad y otras configuraciones de programas no se copian con el perfil; el activador actual está intencionadamente limitado a TEST. No usarlo contra producción ni reiniciar metas, visitas o premios existentes. Su activación/configuración productiva debe verificarse por programa en Lealtad.

## Estado verificable

Cloud no tiene SSH configurado al VPS ni acceso a sus bases. Publicar/fusionar GitHub no certifica un despliegue. Falta obtener versión y servicios reales del VPS, ejecutar actualización allí y verificar usuario Wolf, envío web a CRM productivo y tarjeta inscrita. No registrar un despliegue exitoso hasta comprobar esos resultados.

## Corrección de transferencia — cuenta con correo actualizado

En producción la App quedó actualizada a c0418ea, pero el perfil reportó P2002. El importador buscaba usuarios solo por correo: si la cuenta conservaba su ID pero el correo había cambiado en TEST, intentaba insertar de nuevo el mismo ID. Se reproduce ese caso en PostgreSQL desechable y se corrige la resolución por ID estable, con comprobación separada de que el correo no pertenezca a otra identidad. Se actualiza el correo aprobado junto con el perfil, sin reemplazar contraseña, MFA o sesiones. Una colisión con otro usuario u organización se rechaza antes de escribir. El error de unicidad ahora informa los nombres de campos sin valores privados.

El lanzador monta solo el script de transferencia actualizado en modo lectura dentro de la imagen migradora existente; no requiere reconstruir ni reiniciar la App. Tras incorporar la corrección a main:

```bash
sudo -u emilianorm git -C /home/emilianorm/reymen-ai-ops-preview pull --ff-only origin main
sudo bash /home/emilianorm/reymen-ai-ops-preview/deploy/promote-wolf-profile.sh --apply
```

Validación: seis pruebas del importador, ESLint y sintaxis Bash; reproducción del P2002 original en PostgreSQL nuevo, rollback comprobado y dos importaciones corregidas consecutivas sin duplicar usuarios ni sustituir credenciales. Aún se requiere comprobar el resultado de la ejecución real del VPS; no se ha leído su restricción concreta.

## Publicación del sitio Wolf en el VPS confirmado

Confirmado por inspect: App en /home/emilianorm/reymen-ai-ops-preview/docker/docker-compose.preview.yml, contenedor reymen-ai-ops-preview en proxy-net; test Wolf usa el mismo proxy, y no existía contenedor Wolf productivo. SmartCard público corresponde a /home/emilianorm/reymen-smartcard/infra/docker-compose.yml y requiere su propio pase.

```bash
sudo -u emilianorm git -C /home/emilianorm/reymen-ai-ops-preview pull --ff-only origin main
sudo bash /home/emilianorm/reymen-ai-ops-preview/deploy/configure-wolf-production.sh
```

El instalador valida main/compose local, DNS IPv4 contra app.reymen.mx, organización exacta taller-wolf activa y WORKSHOP activo en la base productiva, proxy confiable único y lectura de los archivos públicos. Nginx se valida con el upstream real antes de activar. Crea de manera atómica docker/docker-compose.wolf-production.yml (ignorado en Git, respaldo de la versión previa); es una configuración adicional, no reemplaza compose/.env existentes. Solo añade tres variables WORKSHOP_WOLF_* a App y el contenedor reymen-wolf-site, en proxy-net, sirviendo sites/taller-wolf/v8 en modo lectura. Reinicia App únicamente si cambió su configuración, verifica salud y después inicia el sitio. Postgres y proxy no se recrean. No reconstruye App ni repite migraciones de base de datos.

La configuración productiva apunta expresamente a reymen-ai-ops-preview:3000; no usa TEST ni el alias compartido app. Conserva límites, IP de proxy conocida y cabeceras. La indexación pública se permite y www redirige 308 al dominio principal (solo se solicita certificado para www si su DNS ya coincide). La provisión TLS depende del proxy/ACME existente y se comprueba desde fuera después de ejecutar.

Futuras ejecuciones de deploy/update.sh incorporan esa configuración adicional si existe y actualizan el sitio y la IP confiable del proxy. Sin ese archivo conservan el flujo anterior.

Validación reproducible: node deploy/test-wolf-production.mjs. Usa red Docker aislada y upstream ficticio solo local, sin conectar bases ni proxy-net reales. Comprueba combinación de Compose conservando una variable previa, rechazo de dominio test, portada 200, POST al upstream productivo, GET 403, cuerpo grande 413, www 308 y cabeceras/indexación. Bash -n y ESLint aprobados. La publicación real aún requiere ejecutar el comando en el VPS y enviar una solicitud real para verificar su llegada al CRM productivo.

## Vista previa del editor Programa

El usuario confirma el sitio público activo; portada y Cotizar devolvieron 200 por HTTPS y coincidieron por SHA256 con v8; assets principales 200, www 308 al dominio principal y salud App/Postgres ok. POST vacío al formulario devolvió 400 invalid sin crear contactos. Falta confirmar un envío real en CRM.

La vista previa de Programa conservaba Premium genérica y podía verse blanca con la paleta guardada aunque inscripción/tarjeta personal ya usaban Wolf Black. ProgramForm ahora resuelve la misma marca, identidad y envoltura de estilos, incluido el logo transparente horizontal y slogan oficial. No escribe datos ni cambia regla/metas/recompensas; el programa real Nueva promo mantiene 11 visitas/Bebida gratis. Se respeta Clásica explícita y no se aplica Wolf a otros negocios. Ocho pruebas de preview/inscripción/Premium, TypeScript y ESLint aprobados. Captura local de la vista previa, no de una cuenta productiva.

La consulta real compartida por el usuario muestra solo Nueva promo y Club Taller Automotriz Wolf activos, con cardTemplate null. Los tres beneficios Wolf aún no están activados en producción. No confundir el render por defecto Premium con una migración de programas.

## Revisión y activación de beneficios reales de Wolf

El usuario pidió coherencia y señaló «Bebida gratis». Los únicos beneficios aprobados son 10% de descuento, cambio de aceite gratis y cambio de balatas al 50%, cada uno a 10 visitas. El 50% se configura CUSTOM específico del servicio, sin porcentaje monetario general de 50% sobre cualquier venta.

```bash
sudo -u emilianorm git -C /home/emilianorm/reymen-ai-ops-preview pull --ff-only origin main
sudo bash /home/emilianorm/reymen-ai-ops-preview/deploy/activate-wolf-loyalty-production.sh --apply
```

Sin --apply solo consulta. El lanzador usa el contenedor y red productivos ya confirmados, monta el código actualizado sobre la imagen migradora existente, muestra revisión sin datos personales, respalda antes de escribir y vuelve a consultar al finalizar. No requiere reconstruir/reiniciar App ni modificar esquema.

La reconciliación se limita al slug exacto taller-wolf, requiere WORKSHOP y LOYALTY activos, bloquea duplicados/alcance incompatible, activa o crea los tres programas con diseño Wolf y elige un predeterminado aprobado. Pausa programas ajenos únicamente cuando no tienen miembros, visitas ni premios. Si un programa activo ajeno tiene historial, o uno aprobado tiene una regla incompatible con progreso previo, se detiene ANTES de escribir; necesita revisión del compromiso existente. No borra ni reasigna miembros, visitas, tokens o recompensas. Si corrige una regla sin historial, crea versión nueva y conserva la antigua. Repetir no duplica programas o versiones correctas; no toca otros negocios.

Los programas antiguos pausados siguen disponibles para consulta administrativa y pueden seguir seleccionados por la cookie de vista del operador. Elegir uno de los nuevos nombres Wolf en Programa para editar el beneficio correcto; la inscripción pública solo lista activos y usa el predeterminado aprobado.

Validación: cinco pruebas con PostgreSQL desechable (preview sin escrituras, repetición, otro negocio intacto, bloqueo por miembro en programa ajeno y por regla incompatible con progreso, versiones antiguas conservadas); CLI real con fixture local Nueva promo/11 visitas/Bebida gratis y comprobación posterior de tres activos a 10 visitas y legado pausado. TypeScript, ESLint y Bash -n aprobados. No se ha ejecutado la activación contra el VPS desde Cloud: requiere la salida del comando real para confirmar estado productivo.

### Inscripciones de Wolf sin uso: revisión del bloqueo

La salida real del VPS mostró Nueva promo con 2 inscripciones y Club Taller Automotriz Wolf con 1; ambos activos con Bebida gratis, cero renglones de visitas y cero premios. La primera revisión bloqueó correctamente antes de cualquier escritura, pero trataba toda inscripción como progreso.

Se refina solo la pausa de programas legacy: una inscripción sin uso no bloquea si también están en cero TODOS sus contadores (totalVisits, cycleVisits, deficitVisits, visitsWithAmount, totalSpent), y no hay filas de visitas/premios. El reporte añade membersWithProgress. Cualquier contador o historial real mantiene el bloqueo transaccional. Las reglas incompatibles de programas canónicos con miembros siguen requiriendo revisión aunque no hayan visitado.

Se conservan las filas completas de miembros, sus tokens, selección e historial; no se reasignan beneficios automáticamente. Al abrir una tarjeta antigua en programa pausado, su selector ofrece los activos nuevos: el cliente confirma Cambiar/Elegir programa. En la administración el legacy sigue visible en pausa para consulta.

Validación: siete pruebas PostgreSQL, incluida igualdad completa de la membresía antes/después, pausa de inscripción sin uso, protección de progreso sin ledger y de importe acumulado con cero visitas. Tipos, ESLint y sintaxis de lanzador aprobados. Falta repetir el comando del VPS para confirmar contadores y activación real.
