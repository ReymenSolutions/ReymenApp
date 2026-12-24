# Plantilla Clásica — tarjeta de miembro

La presentación clásica se actualiza sin cambiar programas, metas, visitas, recompensas, permisos, inscripción o tokens. No requiere migración ni modifica registros. Wolf y la plantilla Premium mantienen sus diseños.

## Presentación

- Tarjeta azul marino metalizada con borde plata, radio 22 px y textura mate sutil.
- Logo configurado del negocio; si falta, inicial real del nombre en un recuadro plata. No se usa un regalo como logo.
- Nombre del miembro, referencia y antigüedad existentes. Sin socios o números de ejemplo en producción.
- Barra de seis píxeles y porcentaje proporcional. Se eliminan los sellos con regalos; Gift aparece en la línea de recompensa.
- Selector separado, pill Cambiar y confirmación Elegir programa. Utiliza la misma acción, programas activos y navegación con el token retornado. La vista personal conserva la condición de mostrarlo solo cuando corresponde.
- QR más pequeño solo por CSS; la generación, contenido y URL se conservan.
- Wallet se presenta con un control oscuro. Los proveedores/rutas y la condición de credenciales son los mismos. Sin credenciales el botón está deshabilitado; con ellas se despliegan los enlaces disponibles. No se ofrece un pase falso ni se inventan credenciales.

## Tokens

`classicTokens` resuelve `--brand-color`, `--brand-contrast` y `--card-bg` a partir de los campos de diseño ya existentes. El naranja es únicamente el valor predeterminado del sistema; una marca azul, roja, etc. se conserva. Los fondos claros se oscurecen visualmente para mantener texto claro legible, sin modificar el color guardado. `--brand-text` asegura legibilidad de la recompensa sobre el fondo oscuro.

## Pie de negocio

`LoyaltyBusinessFooter` recibe nombre, dirección, horarios y WhatsApp públicos. Los campos vacíos se omiten. En la ruta real se dispone del nombre/logo de Organization. Organization y LoyaltyProgram no tienen campos estructurados generales de dirección/horarios/WhatsApp público: este cambio visual no crea columnas, no analiza conocimiento privado ni copia datos de otro cliente. Por eso, mientras no se conecte una fuente pública confirmada, el pie real muestra el nombre y omite los demás campos. La captura utiliza únicamente los datos ilustrativos proporcionados por el usuario.

Los datos externos de SmartCard no se mezclan por nombre de negocio ni se consultan para adivinar una organización. No se inventan teléfonos ni horarios.

## Verificación

Pruebas de presentación/progreso, logo e inicial, token de marca, campos vacíos y selección/confirmación con la misma acción. Se verifican tamaños 320/390/768 px. La captura comparativa es una vista previa sin socios ni QR válidos y no demuestra un despliegue al VPS.

Validación final: 23 pruebas en cinco archivos aprobadas; `npm run typecheck`, ESLint de los componentes modificados y `npm run build` completados. La compilación emitió avisos de DATABASE_URL ausente en este entorno para otras páginas; no se validó base de datos ni despliegue real. `git diff --check` sin errores.

## Ajuste visual azul eléctrico / naranja

La Clásica usa ahora el acabado #123A7A → #0A1E4A, acento predeterminado #FF6B1A, medallón circular, bordes cálidos y brillo azul sutil. El primer número del encabezado existente se destaca sin modificar su texto o los valores de progreso. Los colores guardados por negocio se conservan. QR ilustrativo y datos de ejemplo solo en captura; la tarjeta real conserva datos y QR existentes. Verificados diez tests de componentes, TypeScript y ESLint; 320/390/768 px sin desbordamiento.

### Refinamiento conforme a referencia

Se ajustan exclusivamente CSS y la clase del marco clásico: proporción alta de tarjeta, medallón cobre grabado, reflejos diagonales, marco interior en programa/QR, paleta metálica y QR reducido visualmente. Se mantiene el relleno proporcional real de visitas (3/10 = 30%, aunque el mockup muestre barra llena). Seis pruebas de tarjeta/selector y ESLint aprobados; captura a 393 px y sin desbordamientos a 320/393/768 px. Sin cambios de datos, QR o acciones.

### Brillos metálicos

Refuerzo exclusivamente CSS de reflejos cobre en medallón, bordes, programa y Wallet; halo azul en tarjeta y facetas inferiores. Destellos estáticos, sin animaciones, capas interactivas ni cambios de tamaño o QR. Renderizado comprobado a 320/393/768 px sin desbordamientos; diff sin errores de espacios.

## Continuidad: inscripción Wolf y selector

La ruta de inscripción olvidaba activar `wolfBlack`/`visualIdentity`, a diferencia de la tarjeta personal. Ahora ambas usan Wolf Black para Wolf Premium, incluso con una paleta clara guardada; la presentación fija el contraste negro/blanco/rojo sin modificar registros. Clásica explícita y otros negocios conservan sus plantillas. La nueva textura `wolf-carbon-twill.svg` reemplaza solo el tejido Wolf por fibra fina diagonal; el selector usa grafito mate y el marco exterior otra textura.

`EnrollmentProgramChoice` presenta el mismo pill/Cambiar/Elegir programa que la tarjeta personal. Navega por GET al programa confirmado y conserva `suc`; no llama a inscripción ni cambia membresías. EnrollForm y sus reglas siguen intactos. Se elimina la lista superior de enlaces y se muestra el selector tras la tarjeta solo si hay varios programas. Datos, beneficios y metas siguen viniendo del programa.

Validación: 12 pruebas de identidad, selector, Premium y branding; TypeScript y ESLint. Captura local ilustrativa, sin base real ni despliegue al VPS. Probar en TEST el enlace concreto de Nueva promo y cambiar entre programas antes de inscribir.
