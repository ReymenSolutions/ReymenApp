# Lealtad de Taller Wolf

Tres programas solicitados, cada uno con meta de **10 visitas**:

| Programa | Recompensa | Tratamiento |
|---|---|---|
| Wolf · 10% de descuento | 10% de descuento | Porcentaje 10 |
| Wolf · Cambio de aceite gratis | Un cambio de aceite gratis | Artículo/servicio gratis |
| Wolf · Cambio de balatas al 50% | 50% de descuento en el cambio de balatas | Beneficio específico; no descuento general de 50% en POS |

Las plantillas están en `src/lib/loyalty/wolf-plans.ts`. No se inventaron caducidades, exclusiones, materiales incluidos ni importes monetarios.

## Guardarlos en TEST

1. Entrar con administración en la organización de slug `taller-wolf`, con LOYALTY habilitado.
2. Abrir Lealtad → Programa → Crear otro programa.
3. Elegir una de las tres plantillas de Wolf. Se rellenan nombre, descripción, objetivo, recompensa y diseño.
4. Revisar y guardar. Para admitir inscripciones, seleccionar estado Activo según la decisión del taller.
5. Repetir desde Crear otro programa para las otras dos opciones. No aplicar cada plantilla sobre el mismo programa ya guardado: eso editaría su regla, en lugar de crear tres programas independientes.

Los clientes eligen un programa con el flujo existente de Lealtad. No se creó una regla para que una misma visita genere tres premios simultáneamente. El QR personal aparece al inscribir al socio. La captura de diseño es una vista previa con 0/10 visitas; no prueba que ya existan socios o programas guardados en el VPS.

No se accedió a la base del VPS durante la implementación.

## Activación de los tres programas en TEST

Autorizada por el usuario. Desde SSH del VPS, después de actualizar esta rama:

```bash
sudo /home/emilianorm/reymen-test/app/deploy/test/activate-wolf-loyalty.sh
```

El script identifica `taller-wolf` en `reymen_test`, comprueba WORKSHOP activo y crea o activa los tres programas en una sola transacción. Habilita LOYALTY y aplica el diseño negro/rojo automáticamente. Repetirlo no duplica programas. Si encuentra duplicados o reglas diferentes bajo los mismos nombres, aborta para conservar el historial. No modifica socios, progreso ni recompensas. No cambia el logo general de la organización: la tarjeta usa su logo configurado o el oficial de Wolf como respaldo.

El Cloud de esta conversación no tiene acceso SSH al VPS; no se afirma que la activación remota haya sucedido. La validación se ejecutó dos veces en PostgreSQL desechable local con el esquema actual: tres programas activos, una versión por programa, un solo principal, cero socios creados y otra organización sin cambios.
