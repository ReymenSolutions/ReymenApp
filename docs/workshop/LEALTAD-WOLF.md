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

## Plantillas Clásica y Premium

Cada programa puede elegir su plantilla desde Lealtad → Programa → Plantilla de tarjeta. `cardTemplate` es un campo nullable nuevo de LoyaltyProgram: `classic`, `premium` o null para el predeterminado de la organización. La migración es aditiva. Null conserva Clásica en otros negocios y elige Premium solo para el slug exacto `taller-wolf`. Una elección explícita de Clásica en Wolf se respeta. El activador de TEST aplica Premium junto con la paleta Wolf.

Premium usa el mismo componente en vista previa, inscripción y tarjeta personal. Muestra logo o icono del programa, negocio, saludo, referencia derivada del registro (sin exponer el token), antigüedad, visitas, porcentaje calculado y próxima recompensa o recompensa disponible según los registros reales. La textura es CSS y adopta los colores del programa; no incluye nombres, categorías ni vehículos de ejemplo. Se preserva la minimización del nombre que ya hacía la tarjeta pública.

La tarjeta personal Premium aparece primero; el único selector con botón Cambiar programa queda debajo. El QR, canje y programa siguen usando los mismos servicios, tokens, permisos y restricciones por organización. Cambiar diseño no genera versión de regla, no reinicia visitas ni cambia premios ya emitidos. Apple/Google Wallet siguen su diseño nativo y no intentan reproducir la textura CSS.

El vehículo no se infiere desde el teléfono: falta una relación inequívoca entre una tarjeta y un vehículo si se quiere mostrar ese dato. El componente admite un detalle opcional, pero ninguna ruta lo rellena con un auto inventado. Tampoco se crean niveles de membresía como Black Member.

Validación local: pruebas de render/progreso (incluido 3/10 = 30%), selección por tenant, alternativa Clásica y proveedores Wallet. La integración con PostgreSQL desechable verifica que pasar Premium → Clásica conserva token, progreso y versiones/recompensas. Migraciones completas aplicadas en base desechable. Se revisó la captura a 320, 390 y 768 px sin desbordamientos. La captura es de vista previa con datos ilustrativos y QR sin validez, no una tarjeta extraída del VPS.

El selector Premium distingue Cambiar (abre las opciones) de Elegir programa (confirma). La cápsula muestra la opción elegida en el formulario; solo se guarda después de confirmar. La identidad por defecto de Wolf Premium utiliza la versión transparente oficial incluida en la web, preservando sus letras reales. No se sustituyen los logos personalizados de otros negocios.

La tarjeta personal Premium conserva un solo contenedor, con superficies distintas según la referencia: carbono únicamente en la cabecera (`/loyalty/carbon-weave.svg`), gris oscuro mate en el selector, gris claro en la zona del QR y pie gris oscuro. Las zonas inferiores usan un grano fino (`/loyalty/matte-grain.svg`), sin fibra de carbono. La recompensa permanece verde; la etiqueta diferencia próxima recompensa de recompensa disponible. El QR conserva contraste blanco/negro para lectura.

## Presentación black de Wolf (última referencia aprobada)

Solo la vista personal Wolf Premium usa la presentación `wolf-black`: negro metalizado y carbono sutil arriba, rótulos visuales WOLF CLUB / BLACK MEMBER, recompensa roja, programa separado por 16 px, QR blanco y pie oscuro unido al QR. BLACK MEMBER es únicamente el texto visual pedido; no se creó un nivel de permisos o un plan comercial. La cabeza y las letras WOLF se muestran en horizontal mediante encuadres CSS del mismo logo oficial; no se sustituyó su tipografía por una fuente inventada.

Se conservan datos, historial, URL/imagen de QR y acciones del selector. El saludo y la referencia se formatean visualmente como nombre y Nº WOLF-[referencia real]. No se guarda Carlos M., Audi A1 2021, WOLF-0042 ni Nov 2026 en ninguna tarjeta: esos datos se utilizaron únicamente en la captura ilustrativa solicitada. El vehículo no aparece en las tarjetas reales si no existe una relación confirmada. Las otras organizaciones y Clásica conservan sus presentaciones.
