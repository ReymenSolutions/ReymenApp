import { WorkshopPractice } from "./WorkshopPractice";
import Link from "next/link";
import { BookOpen, ChevronRight } from "lucide-react";

type Text = [string, string];
type Topic = {
  id: string;
  title: Text;
  steps: Text[];
  href?: string;
  financial?: boolean;
};

const route = "/portal/workshop?tab=";
const topics: Topic[] = [
  {id:"corrections",title:["Corregir errores y cancelar","Correct mistakes and cancel"],steps:[
    ["En Mis cotizaciones, abre «Corregir o cancelar cotización». Un borrador sin folio permite editar auto, servicio, conceptos, cantidades, precio, costo e IVA. Guarda al terminar.","In My quotes, open “Correct or cancel quote”. A draft without a reference allows edits to vehicle, service, items, quantities, price, cost and VAT. Save when finished."],
    ["Para una cotización emitida, crea una revisión editable. La nueva versión requiere su propio folio, envío y aprobación. La anterior conserva su historia; cancélala si ya no será válida. Una orden existente se administra desde Órdenes.","For an issued quote, create an editable revision. The new version needs its own reference, sending and approval. The original retains its history; cancel it if it is no longer valid. Manage an existing order from Orders."],
    ["Puedes cancelar una cotización sin orden indicando el motivo. Se cierra como Rechazada. Si tiene orden, revisa la cancelación desde esa orden.","You can cancel a quote without an order by entering a reason. It closes as Rejected. If it has an order, review cancellation from that order."],
    ["El administrador abre «Devoluciones, correcciones y cancelación» en la orden para revisar el historial. Para corregir un cobro, registra la devolución realizada y su método. Después registra el pago correcto. La devolución aumenta el saldo pendiente.","The administrator opens “Refunds, corrections and cancellation” on the order to review its history. To correct a collection, record the actual refund and its method. Then record the correct payment. A refund increases the outstanding balance."],
    ["Al cancelar la orden, acuerda con el cliente cuánto dinero conserva el taller. La diferencia con los pagos netos recibidos se registra como devolución y todo el saldo pendiente se condona. Cobra cualquier importe adicional acordado antes de cancelar.","When canceling an order, agree with the customer how much money the workshop retains. The difference from net payments received is recorded as a refund and the entire outstanding balance is waived. Collect any additional agreed amount before cancellation."],
    ["Indica por cada refacción descontada cuántas piezas regresan físicamente al inventario. Deja cero en piezas utilizadas o entregadas. Confirma motivo, método y devolución realizada. La orden cancelada conserva sus movimientos y queda cerrada.","For each issued part, specify how many units physically return to inventory. Leave zero for used or handed-over parts. Confirm the reason, method and actual refund. The canceled order retains its movements and closes."],
    ["Si el mecánico reportó dinero pendiente de confirmar, caja debe resolver ese aviso primero. Las órdenes entregadas o canceladas quedan cerradas. Si aparece un aviso de cambios recientes, recarga y revisa los importes antes de repetir.","If a mechanic reported money awaiting confirmation, the cashier must resolve that notice first. Delivered or canceled orders remain closed. If a recent-changes warning appears, reload and review amounts before retrying."],
  ],financial:true},

  {
    id: "panel",
    title: ["Panel y pendientes del día", "Dashboard and daily tasks"],
    href: route + "panel",
    financial: true,
    steps: [
      [
        "Empieza en «¿Qué vas a hacer?». Cada botón dice cuántos autos esperan ahí. Al tocarlo ves la lista y lo que sigue para cada uno.",
        "Start at “What do you need to do?”. Each button shows how many vehicles are waiting. Open it to see the list and the next step for each one.",
      ],
      [
        "Abre caja al iniciar el día y ciérrala al terminar. Abrir caja registra el inicio de la jornada; los ingresos se registran al confirmar pagos.",
        "Open the cash box at the start of the day and close it at the end. Opening records the shift start; income is recorded when payments are confirmed.",
      ],
      [
        "Si un auto lleva 24 horas listo y tiene saldo, ábrelo en «Cobrar y entregar». Puedes registrar el pago recibido o aplazar el recordatorio 24 horas.",
        "When a vehicle has been ready for 24 hours with an outstanding balance, open it in “Collect and deliver”. Record the money received or postpone the reminder for 24 hours.",
      ],
      [
        "«Autorizaciones» avisa qué cotizaciones están por vencer. En «Ver ingresos y órdenes recientes» están la gráfica y los filtros de fecha.",
        "“Approvals” flags quotes about to expire. The chart and date filters are under “See income and recent orders”.",
      ],
    ],
  },
  {
    id: "contacts",
    title: [
      "Contactos: identificar al cliente",
      "Contacts: identify the customer",
    ],
    href: route + "contacts",
    steps: [
      [
        "Busca el nombre o teléfono antes de crear otra ficha. Aquí aparecen los contactos del CRM y los vehículos o solicitudes vinculados.",
        "Search by name or phone before creating another record. This section shows CRM contacts and their linked vehicles or requests.",
      ],
      [
        "Para un cliente nuevo, pide al administrador que lo registre en el CRM. Si llegó por la web, abre su solicitud en Cotizaciones y verifica su identidad antes de crear cliente y vehículo.",
        "For a new customer, ask an administrator to register them in the CRM. For a website request, open it in Quotes and verify their identity before creating the customer and vehicle.",
      ],
      [
        "Si encuentras duplicados, el administrador puede usar la revisión y fusión del CRM después de verificar a quién pertenecen.",
        "If you find duplicates, an administrator can use CRM duplicate review and merge after verifying who the records belong to.",
      ],
    ],
  },
  {
    id: "vehicles",
    title: [
      "Vehículos: registrar o encontrar un auto",
      "Vehicles: register or find a vehicle",
    ],
    href: route + "vehicles",
    steps: [
      [
        "Selecciona un cliente registrado. Elige o escribe marca y modelo, captura el año y añade la placa, VIN y kilometraje que tengas.",
        "Select a registered customer. Choose or enter the make and model, enter the year and add the plate, VIN and mileage you have.",
      ],
      [
        "Puedes guardar el vehículo con placa o kilometraje pendientes. Para emitir una cotización con folio y PDF debes completarlos, junto con el nombre y teléfono del cliente. El VIN es opcional.",
        "You can save the vehicle while plate or mileage are pending. Complete them, along with customer name and phone, before issuing a numbered PDF quote. The VIN is optional.",
      ],
      [
        "Pulsa «Cotizar este auto» después de guardarlo. Para un vehículo existente, abre su historial para consultar trabajos anteriores y el próximo servicio registrado.",
        "After saving, select “Quote this vehicle”. For an existing vehicle, open its history to review previous work and the recorded next service.",
      ],
    ],
  },
  {
    id: "quotes",
    title: [
      "Cotizaciones: de la solicitud a la aprobación",
      "Quotes: from request to approval",
    ],
    href: route + "quotes",
    steps: [
      [
        "«Por atender» muestra solicitudes de la web. Abre la tarjeta para leer el servicio pedido. Cotizar prepara los datos; descartar retira la solicitud de esta bandeja.",
        "“To review” shows website requests. Open a card to read the requested service. Quote prepares its details; dismiss removes the request from this inbox.",
      ],
      [
        "En «Nueva cotización», avanza por Auto → Servicio → Precio. Elige una plantilla del catálogo o escribe los conceptos. El precio neto es lo que cobras antes del IVA; el costo neto es lo que te cuesta a ti.",
        "In “New quote”, follow Vehicle → Service → Price. Select a catalog template or enter the items. Net price is what you charge before VAT; net cost is what the item costs you.",
      ],
      [
        "Revisa «Incluye IVA». Activado suma 16%; desactivado muestra total sin IVA. Guarda el borrador. Comprueba placa, kilometraje, nombre y teléfono antes de emitir el folio (el VIN es opcional).",
        "Review “Includes VAT”. Enabled adds 16%; disabled shows the total without VAT. Save the draft. Check plate, mileage, customer name and phone before issuing its reference number (the VIN is optional).",
      ],
      [
        "Abre «Ver PDF» para revisar o imprimir. «Enviar por WhatsApp» prepara el mensaje; envíalo en WhatsApp y vuelve para marcar la cotización como enviada. Descarga el PDF y adjúntalo si el cliente lo necesita.",
        "Open “View PDF” to review or print. “Send via WhatsApp” prepares the message; send it in WhatsApp and return to mark the quote as sent. Download and attach the PDF if the customer needs it.",
      ],
      [
        "Cuando el cliente autorice, pulsa «Registrar aprobación» y elige cómo la recibiste. Su respuesta en WhatsApp se registra manualmente. Después, «Convertir a orden» copia los conceptos una sola vez.",
        "When the customer authorizes the work, select “Record approval” and choose how you received it. WhatsApp approval is recorded manually. Then “Convert to order” copies the items once.",
      ],
      [
        "En «Mis cotizaciones» busca por cliente o placa y filtra por estado o fechas. «Borrador» sigue en preparación, «Enviada» espera respuesta, «Aprobada» tiene autorización y «Convertida» ya tiene orden.",
        "In “My quotes”, search by customer or plate and filter by status or dates. Draft is in preparation, Sent awaits a reply, Approved has authorization and Converted already has a work order.",
      ],
    ],
  },
  {
    id: "orders",
    title: [
      "Órdenes: recepción, reparación y entrega",
      "Orders: intake, repair and delivery",
    ],
    href: route + "orders",
    steps: [
      [
        "El administrador convierte la cotización aprobada. El mecánico abre «Trabajos disponibles» y pulsa «Tomar trabajo». La orden aparece entre sus trabajos asignados.",
        "An administrator converts the approved quote. The mechanic opens “Available jobs” and selects “Take job”. The order appears in their assigned jobs.",
      ],
      [
        "En Recepción, captura kilometraje, combustible, falla reportada, daños previos, testigos y pertenencias. Guarda los datos y sube una foto de antes. Después pasa a Diagnóstico.",
        "At intake, enter mileage, fuel level, reported issue, prior damage, warning lights and belongings. Save the details and upload a before photo. Then move to Diagnosis.",
      ],
      [
        "Escribe lo que encontraste y guarda. Inicia reparación cuando las refacciones estén disponibles. Si aparece trabajo adicional, pide autorización al cliente y al administrador antes de agregarlo.",
        "Record and save your findings. Start repair when parts are available. For additional work, ask the customer and administrator for authorization before adding it.",
      ],
      [
        "Sube una foto del trabajo realizado y marca «Lista para entregar». Al entregar, sube la foto final, confirma el kilometraje y registra la entrega de refacciones usadas.",
        "Upload a photo of the completed work and mark “Ready for delivery”. At handover, upload the final photo, confirm mileage and record the return of replaced parts.",
      ],
      [
        "Caja debe registrar los pagos. Con saldo pendiente, la entrega requiere que el administrador registre crédito explícito. Una orden entregada queda cerrada para edición.",
        "The cashier records payments. Delivery with a balance requires explicit credit authorization from an administrator. A delivered order is closed for editing.",
      ],
    ],
  },
  {
    id: "payments",
    title: [
      "Anticipos, abonos y pago final",
      "Deposits, partial payments and final payment",
    ],
    steps: [
      [
        "Si recibes dinero antes de reparar, usa la orden del trabajo autorizado. Anota el importe y si fue efectivo, transferencia o tarjeta.",
        "When receiving money before repairs, use the order for the authorized work. Record the amount and whether it was cash, transfer or card.",
      ],
      [
        "Como mecánico, abre «Recibí un pago · avisar a caja» en tu orden. Envía el aviso y consulta «Mis avisos a caja» para ver si está pendiente, confirmado o descartado.",
        "As a mechanic, open “I received a payment · notify cashier” on your order. Send the notice and check “My payment notices” for pending, confirmed or dismissed status.",
      ],
      [
        "Caja confirma el dinero recibido desde el Panel. El saldo baja cuando confirma. Si el aviso es incorrecto, caja puede descartarlo y pedir que se revise.",
        "The cashier confirms the money received from the dashboard. The balance decreases on confirmation. If the notice is incorrect, the cashier can dismiss it and ask for a review.",
      ],
      [
        "El administrador también puede registrar un anticipo o abono desde la cotización aprobada. Para liquidar, confirma el saldo realmente recibido con «Marcar como pagada».",
        "An administrator can also record a deposit or partial payment from the approved quote. To settle it, confirm the actual remaining amount received using “Mark as paid”.",
      ],
      [
        "Ejemplo: trabajo de $1,000 MXN y anticipo de $300 MXN dejan $700 MXN pendientes. Al recibir y confirmar los $700, queda pagado. Si hay un aviso del mecánico pendiente, revísalo primero en el Panel.",
        "Example: a MXN $1,000 job and MXN $300 deposit leave MXN $700 outstanding. Receiving and confirming the remaining MXN $700 settles it. Review any pending mechanic notice on the dashboard first.",
      ],
    ],
  },
  {
    id: "inventory",
    title: ["Inventario: consultar refacciones", "Inventory: check parts"],
    href: route + "inventory",
    financial: true,
    steps: [
      [
        "Busca por nombre o SKU, que es la clave de la refacción. Al crearla, registra unidad, costo neto, precio de venta neto y stock mínimo.",
        "Search by name or SKU, the part reference code. When adding a part, enter unit, net cost, net sale price and minimum stock.",
      ],
      [
        "La existencia se calcula con los movimientos. Registra compras para recibir piezas. Al iniciar la reparación, las piezas vinculadas a la orden se descuentan; si faltan, registra primero la compra.",
        "Stock is calculated from movements. Record purchases to receive parts. Linked parts are deducted when repair starts; if stock is insufficient, record the purchase first.",
      ],
    ],
  },
  {
    id: "purchases",
    title: ["Compras y gastos de refacciones", "Parts purchases and expenses"],
    href: route + "purchases",
    financial: true,
    steps: [
      [
        "Selecciona proveedor y refacciones, cantidades y costo unitario neto. Usa lo que realmente pagó el taller para el costo.",
        "Enter supplier, parts, quantities and net unit cost. Use the workshop’s actual purchase cost.",
      ],
      [
        "Marca «Pagada ahora» solo cuando se haya pagado y elige el método. Guardar registra existencias y, si está pagada, un egreso en caja.",
        "Select “Paid now” only once it has been paid and choose the method. Saving records stock and, for a paid purchase, a cash outflow.",
      ],
      [
        "El acceso «Registrar gasto» abre este formulario de compra pagada. El formulario requiere refacciones; pide al administrador revisar los gastos de otro tipo.",
        "The “Record expense” shortcut opens this paid-purchase form. The form requires parts; ask the administrator to review other types of expense.",
      ],
    ],
  },
  {
    id: "cash",
    title: [
      "Caja: confirmar y revisar dinero",
      "Cash: confirm and review money",
    ],
    href: route + "cash",
    financial: true,
    steps: [
      [
        "Abre y cierra la jornada desde el Panel. En Caja, consulta fecha, concepto, método e importe de cada movimiento. Filtra fechas para revisar otros días.",
        "Open and close the shift from the dashboard. In Cash, review date, description, method and amount for each transaction. Filter dates to review other days.",
      ],
      [
        "Los anticipos y pagos confirmados son ingresos. Las compras pagadas son egresos. Para registrar un cobro, abre la orden o cotización correspondiente y confirma el dinero recibido.",
        "Confirmed deposits and payments are income. Paid purchases are expenses. To record a collection, open its order or quote and confirm the money received.",
      ],
      [
        "Ante una posible cancelación, usa «Revisar cancelación» para consultar el trabajo, las piezas y los pagos. El administrador puede registrar la cancelación con el acuerdo de devolución y las piezas que regresan.",
        "For a possible cancellation, use “Review cancellation” to check work, parts and payments. The administrator can record cancellation with the refund agreement and returned parts.",
      ],
    ],
  },
  {
    id: "settings",
    title: [
      "Configuración y plantillas de servicios",
      "Settings and service templates",
    ],
    href: route + "settings",
    financial: true,
    steps: [
      [
        "Configura vigencia de cotizaciones y garantía en días y kilómetros según los acuerdos del taller.",
        "Set quote validity and warranty days and mileage according to workshop agreements.",
      ],
      [
        "Agrega nombres de servicios en español e inglés y, si los tienen fijos, su precio y costo neto. Todo servicio activo se puede elegir en una nueva cotización; si no tiene precio, lo escribes ahí.",
        "Add service names in Spanish and English and, if fixed, their net price and cost. Every active service can be chosen in a new quote; if it has no price, you enter it there.",
      ],
      [
        "Usa «Practicar en modo demo», al final de esta guía, para ensayar el recorrido con ejemplos locales. La práctica se reinicia y no registra dinero ni clientes.",
        "Use “Practice in demo mode”, at the end of this guide, to rehearse the flow with local examples. Practice can be reset and does not record money or customers.",
      ],
    ],
  },
  {
    id: "help",
    title: [
      "Si un paso no te deja continuar",
      "If a step will not let you continue",
    ],
    steps: [
      [
        "PDF sin folio: revisa nombre, teléfono, placa, VIN y kilometraje. Cotización vencida: crea una nueva y confirma los precios.",
        "PDF has no reference number: check name, phone, plate, VIN and mileage. Expired quote: create a new one and confirm pricing.",
      ],
      [
        "Diagnóstico o reparación bloqueados: revisa datos de recepción, fotos, diagnóstico y existencias. Entrega bloqueada: revisa foto final, kilometraje y saldo.",
        "Diagnosis or repair blocked: check intake details, photos, diagnosis and stock. Delivery blocked: check final photo, mileage and balance.",
      ],
      [
        "Si falta una pestaña o un botón, tu cuenta puede tener otro permiso. Pide ayuda al administrador del taller e indícale el auto o placa y el mensaje que aparece.",
        "If a tab or button is missing, your account may have a different permission. Ask the workshop administrator for help and share the vehicle or plate and the message shown.",
      ],
    ],
  },
];

export function WorkshopGuide({
  es,
  canManageFinancials,
  mechanic,
}: {
  es: boolean;
  canManageFinancials: boolean;
  mechanic: boolean;
}) {
  const index = es ? 0 : 1;
  const visible = topics.filter((t) => !t.financial || canManageFinancials);
  return (
    <section
      aria-labelledby="guide-title"
      className="mx-auto max-w-4xl space-y-5 text-slate-900"
    >
      <header>
        <h2
          id="guide-title"
          className="flex items-center gap-2 text-2xl font-bold text-slate-950"
        >
          <BookOpen aria-hidden />
          {es ? "Guía de uso de Workshop" : "Workshop user guide"}
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          {es
            ? "Para completar un trabajo, sigue este orden: recibir → cotizar → aprobar → reparar → cobrar → entregar. Abre un tema para ver qué hacer."
            : "To complete a job, follow intake → quote → approve → repair → collect → deliver. Open a topic to see what to do."}
        </p>
        <p className="mt-2 text-sm text-slate-600">
          {mechanic
            ? es
              ? "En Órdenes puedes preparar una cotización sin precios. Escribe el identificador del vehículo, el trabajo, las piezas y cantidades. Administración revisa el borrador, pone los precios y emite."
              : "In Orders you can prepare an unpriced quote. Enter the vehicle ID, work, parts and quantities. Office staff review the draft, set prices and issue the quote."
            : es
              ? "El administrador gestiona cotizaciones, precios y caja; el mecánico realiza el trabajo, completa el checklist y sube fotos."
              : "The administrator manages quotes, prices and cash; the mechanic performs the work, completes the checklist and uploads photos."}
        </p>
      </header>
      <nav
        aria-label={es ? "Temas de la guía" : "Guide topics"}
        className="flex flex-wrap gap-2"
      >
        {visible.map((t) => (
          <a
            key={t.id}
            href={"#guide-" + t.id}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm hover:bg-slate-50"
          >
            {t.title[index]}
          </a>
        ))}
      </nav>
      {visible.map((t) => (
        <details
          key={t.id}
          id={"guide-" + t.id}
          open={t.id === "orders"}
          className="scroll-mt-5 rounded-xl border border-slate-200 bg-white p-4 shadow-card"
        >
          <summary className="cursor-pointer text-base font-semibold">
            {t.title[index]}
          </summary>
          <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-relaxed">
            {t.steps.map(([esText, enText], i) => (
              <li key={i}>{es ? esText : enText}</li>
            ))}
          </ol>
          {t.href && (!mechanic || t.id === "orders") && (
            <Link
              href={t.href}
              className="mt-4 inline-flex items-center gap-1 rounded-lg bg-[#245A9F] px-4 py-2 text-sm font-semibold text-[#fff] hover:bg-[#1C4A84]"
            >
              {es ? "Ir a este apartado" : "Open section"}
              <ChevronRight size={16} aria-hidden />
            </Link>
          )}
        </details>
      ))}
      {canManageFinancials && <WorkshopPractice es={es} />}
    </section>
  );
}
