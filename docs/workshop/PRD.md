# Producto — Reymen Talleres

Fuente de verdad: [especificación](./reymen-talleres-spec.md). El módulo vive dentro de ReymenApp y reutiliza el CRM. Taller Wolf es el piloto. No se importan registros de Muse ni se activa cobro automático.

El MVP debe cubrir recepción y vehículo, cotización neta con IVA, PDF sin costos, aprobación y conversión irreversible, inventario trazado, compras, caja, entrega con saldo controlado, historial y landing conectada a Lead. La UI debe funcionar en español e inglés. Los criterios de aceptación completos están en la especificación; ninguno se considera cumplido por tener solo esquema o pantallas vacías.

Fuera de alcance: CFDI, agenda, nómina, multi-sucursal y portal del cliente. La suscripción mensual de Taller Wolf sigue tentativa y sin fecha de inicio.


## 9 diciembre 2026 — Facturación Fase 2A sandbox

Se incorpora Fase 2A CFDI 4.0 solo como piloto sandbox de Wolf, desactivado por defecto. Owner exclusivo, ingreso PUE con pago confirmado y preview; sin retail/global/PPD. No es facturación productiva habilitada.

Detalle de operación, variables, decisiones y pendientes: [FACTURACION_2A.md](FACTURACION_2A.md). Auditoría previa: [FACTURACION_2A_AUDITORIA.md](FACTURACION_2A_AUDITORIA.md).


### Cierre técnico independiente — Fase 2A

Cierre de trabajo independiente: borrador editable con confirmación por revisión, cobro y conceptos revalidados antes de emitir. La aceptación autenticada en ambos temas quedó automatizada sin datos del cliente. Bloqueo externo: probar PAC real de sandbox con sus credenciales y luego validación fiscal del contador. Ver [FACTURACION_2A.md](FACTURACION_2A.md) para reproducir pruebas y lista de insumos externos.
