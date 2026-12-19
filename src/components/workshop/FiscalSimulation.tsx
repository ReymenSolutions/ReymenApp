'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { simulateWorkshopDocument } from '@/actions/workshop-simulation';
import type { SimulationInput, SimulationResult } from '@/lib/workshop/fiscal/simulation';
import type { Receiver } from '@/lib/workshop/fiscal/security';
import { translateServerMessage } from '@/lib/server-messages';
import styles from './Fiscal.module.css';
import { FiscalSummary } from './FiscalSummary';
import { ReceiverInputs } from './FiscalForms';

type Props = {
    es: boolean;
    orderId?: string;
    configs: { id: string; rfc: string }[];
    receiver: Receiver;
    payments: { id: string; label: string; card: boolean }[];
};

export function FiscalSimulation({ es, orderId, configs, receiver, payments }: Props) {
    const router = useRouter();
    const [kind, setKind] = useState<SimulationInput['kind']>(orderId ? 'PPD' : 'GLOBAL');
    const [data, setData] = useState(receiver);
    const [movement, setMovement] = useState('');
    const [pending, start] = useTransition();
    const [preview, setPreview] = useState<SimulationResult>();
    const [error, setError] = useState('');
    const usesPayment = kind === 'PAGO' || kind === 'ANTICIPO';
    return <details className="my-5">
        <summary>{kind === 'GLOBAL' ? (es ? 'Simular factura global diaria' : 'Simulate daily global invoice') : es ? 'Simular PPD, pagos, anticipos o notas' : 'Simulate PPD, payments, advances or credits'}</summary>
        <p className={styles.warning}>{es ? 'Solo pruebas. Sin validez fiscal. Revisar con contador. Confirmar reserva las órdenes en esta base de prueba.' : 'Test only. No tax validity. Review with accountant. Confirmation reserves the orders in this test database.'}</p>
        <form className="space-y-3" onChange={() => { setPreview(undefined); setError(''); }} onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const input: SimulationInput = { kind, orders: orderId ? [orderId] : [], configId: String(form.get('issuer')),
                ...(kind === 'GLOBAL' ? { day: String(form.get('day')), card: form.get('card') as '04' | '28' || undefined } : {}),
                ...(kind === 'PPD' || kind === 'ANTICIPO' || kind === 'GLOBAL' ? { receiver: data } : {}),
                ...(usesPayment ? { movement, card: form.get('card') as '04' | '28' || undefined } : {}),
                ...(kind === 'ANTICIPO' ? { reason: String(form.get('reason')), unpriced: form.has('unpriced') ? true as const : undefined } : {}),
                ...(kind === 'NOTA' ? { reason: String(form.get('reason')) } : {}),
                ...(kind === 'APLICACION' || kind === 'NOTA' ? { amount: String(form.get('amount')) } : {}) };
            start(async () => {
                setError('');
                const response = await simulateWorkshopDocument(input, preview?.revision);
                if (!response.ok) {
                    setPreview(undefined);
                    setError(translateServerMessage(response.message, es ? 'es' : 'en'));
                    return;
                }
                setPreview(response.result);
                if (response.result.id) router.refresh();
            });
        }}>
            <fieldset disabled={pending} className="space-y-3">
                {kind === 'GLOBAL' ? <>
                    <label>{es ? 'Día de entrega en la zona del taller' : 'Delivery day in workshop time'}
                        <input type="date" className={styles.input} name="day" required/>
                    </label>
                    <p>{es ? 'Solo entregadas y pagadas sin factura, solicitud individual, crédito ni devolución. Verifica el receptor y captura el CP de expedición.' : 'Paid deliveries only. Excludes prior invoices, individual requests, credit and refunds. Check the recipient and enter the issuing postal code.'}</p>
                </> : <label>{es ? 'Documento' : 'Document'}
                    <select className={styles.input} value={kind} onChange={e => setKind(e.target.value as SimulationInput['kind'])}>
                        <option value="ANTICIPO">{es ? 'Anticipo fiscal' : 'Tax advance'}</option>
                        <option value="APLICACION">{es ? 'Aplicar anticipo' : 'Apply advance'}</option>
                        <option value="NOTA">{es ? 'Nota de crédito' : 'Credit note'}</option>
                        <option value="PPD">{es ? 'PPD · crédito autorizado' : 'PPD · approved credit'}</option>
                        <option value="PAGO">{es ? 'Complemento de pago' : 'Payment receipt'}</option>
                    </select>
                </label>}
                <label>{es ? 'Emisor' : 'Issuer'}<select required className={styles.input} name="issuer">
                    {configs.map(c => <option key={c.id} value={c.id}>{c.rfc}</option>)}
                </select></label>
                {kind === 'ANTICIPO' && <>
                    <label><input type="checkbox" name="unpriced" required/> {es ? 'Al cobrar se desconocía el servicio o el precio. Revisar con contador.' : 'The service or price was undetermined at payment. Review with accountant.'}</label>
                    <label>{es ? 'Justificación' : 'Reason'}<input required minLength={10} maxLength={500} className={styles.input} name="reason"/></label>
                </>}
                {kind === 'NOTA' && <label>{es ? 'Motivo del egreso' : 'Reason for credit'}
                    <input required minLength={10} maxLength={500} className={styles.input} name="reason"/>
                </label>}
                {(kind === 'APLICACION' || kind === 'NOTA') && <label>{es ? 'Importe a aplicar' : 'Amount to apply'}
                    <input required type="number" step="0.01" min="0.01" className={styles.input} name="amount"/>
                </label>}
                {(kind === 'PPD' || kind === 'ANTICIPO' || kind === 'GLOBAL') && <ReceiverInputs es={es} data={data} set={setData}/>}
                {usesPayment && <label>{es ? 'Abono confirmado' : 'Confirmed payment'}
                    <select className={styles.input} required value={movement} onChange={e => setMovement(e.target.value)}>
                        <option value="">{es ? 'Elige un abono' : 'Choose a payment'}</option>
                        {payments.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                    </select>
                </label>}
                {(kind === 'GLOBAL' || (usesPayment && payments.find(p => p.id === movement)?.card)) && <select required={kind !== 'GLOBAL'} className={styles.input} name="card">
                    <option value="">{es ? 'Tipo de tarjeta' : 'Card type'}</option>
                    <option value="04">{es ? '04 · Crédito' : '04 · Credit'}</option>
                    <option value="28">{es ? '28 · Débito' : '28 · Debit'}</option>
                </select>}
                {preview && <FiscalSummary es={es} value={JSON.parse(preview.summary)}/>}
                {error && <p role="alert" className={styles.danger}>{error}</p>}
                {preview?.id ? <p>{es ? 'Simulación guardada' : 'Simulation saved'} · {preview.id}</p> :
                    <button disabled={pending || !configs.length} className={styles.button}>
                        {preview ? (es ? 'Confirmar simulación' : 'Confirm simulation') : (es ? 'Ver simulación' : 'Preview simulation')}
                    </button>}
            </fieldset>
        </form>
    </details>;
}
