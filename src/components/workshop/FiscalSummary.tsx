const labels: Record<string, [string, string]> = {
    tipo: ['Tipo', 'Type'], moneda: ['Moneda', 'Currency'], emisor: ['Emisor', 'Issuer'], nombre: ['Nombre', 'Name'],
    documento: ['Documento', 'Document'], metodo: ['Método', 'Method'], forma: ['Forma de pago', 'Payment form'],
    receptor: ['Receptor', 'Recipient'], regimenFiscal: ['Régimen', 'Tax regime'], cpFiscal: ['CP fiscal', 'Tax postal code'],
    usoCfdiDefault: ['Uso CFDI', 'CFDI use'], conceptos: ['Conceptos', 'Items'], items: ['Detalle', 'Details'],
    concepto: ['Concepto', 'Description'], cantidad: ['Cantidad', 'Quantity'], importeNeto: ['Neto', 'Net amount'],
    ivaImporte: ['IVA', 'VAT'], iva: ['IVA', 'VAT'], neto: ['Neto', 'Net amount'], subtotalNeto: ['Subtotal neto', 'Net subtotal'],
    valorUnitarioNeto: ['Precio neto', 'Net price'], claveProdServ: ['Clave SAT', 'SAT code'], claveUnidad: ['Unidad', 'Unit'],
    objetoImp: ['Objeto de impuesto', 'Tax object'], movimiento: ['Cobro', 'Payment'], fecha: ['Fecha', 'Date'],
    parcialidad: ['Parcialidad', 'Installment'], saldoAnterior: ['Saldo anterior', 'Previous balance'],
    pagado: ['Pagado', 'Paid'], insoluto: ['Insoluto', 'Outstanding balance'], motivo: ['Motivo', 'Reason'],
    anticipoSimulado: ['Anticipo simulado', 'Simulated advance'], orden: ['Orden', 'Order'], totalOperacion: ['Total de la operación', 'Transaction total'],
    importeSinAnticipoAplicado: ['Total menos anticipo aplicado', 'Total less applied advance'], disponible: ['Disponible', 'Available'],
    aplicado: ['Aplicado', 'Applied'], remanente: ['Remanente', 'Remaining'], acumulado: ['Acumulado', 'Cumulative credit'],
    periodo: ['Periodo', 'Period'], periodicidad: ['Periodicidad', 'Frequency'], operaciones: ['Operaciones', 'Transactions'],
    tarjeta: ['Tarjeta', 'Card'], uuidOrigen: ['UUID de origen', 'Original UUID'], uuidSimulado: ['UUID simulado', 'Simulated UUID'],
};
const english: Record<string, string> = {
    PAGO: 'Payment', ANTICIPO: 'Advance', APLICACION: 'Advance applied', NOTA: 'Credit note',
    EGRESO: 'Credit', DIARIA: 'Daily', GLOBAL: 'Global invoice',
};
export function FiscalSummary({ value, es }: { value: unknown; es: boolean }) {
    if (value == null) return null;
    if (typeof value !== 'object') return <span className="break-all">{String(value)}</span>;
    return <dl className="my-2 space-y-1 border-l pl-3 text-sm">
        {Object.entries(value).filter(([key, item]) => item != null && !['id', 'customerId', 'request', 'ambiente'].includes(key))
            .map(([key, item]) => <div key={key}>
                <dt className="inline font-semibold">{Array.isArray(value) ? Number(key) + 1 : labels[key]?.[es ? 0 : 1] ?? key.toUpperCase()}</dt>{' '}
                <dd className="inline">{!es && ['tipo', 'periodicidad'].includes(key) && typeof item === 'string'
                    ? english[item] ?? item : <FiscalSummary value={item} es={es}/>}</dd>
            </div>)}
    </dl>;
}
