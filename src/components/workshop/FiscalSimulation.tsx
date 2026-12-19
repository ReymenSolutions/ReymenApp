'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { simulateWorkshopDocument, voidWorkshopSimulation } from '@/actions/workshop-simulation';
import type { SimulationInput, SimulationResult } from '@/lib/workshop/fiscal/simulation';
import type { Receiver } from '@/lib/workshop/fiscal/security';
import { translateServerMessage } from '@/lib/server-messages';
import styles from './Fiscal.module.css';
import { FiscalSummary } from './FiscalSummary';
import { ReceiverInputs } from './FiscalForms';

type Props = {
    es: boolean;
    orderId?: string;
    configs: { id: string; rfc: string; cpFiscal?: string }[];
    available?: SimulationInput['kind'][];
    receiver: Receiver;
    payments: { id: string; label: string; card: boolean }[];
};

export function FiscalSimulation({ es, orderId, configs, receiver, payments, available }: Props) {
    const router = useRouter();
    const [kind, setKind] = useState<SimulationInput['kind']>(orderId ? available?.[0] ?? 'PPD' : 'GLOBAL');
    const [data, setData] = useState(receiver);
    const [movement, setMovement] = useState('');
    const [pending, start] = useTransition();
    const [preview, setPreview] = useState<SimulationResult>();
    const [error, setError] = useState('');
    const [issuer, setIssuer] = useState(configs[0]?.id ?? '');
    if (orderId && !available?.length) return null;
    const usesPayment = kind === 'PAGO' || kind === 'ANTICIPO';
    return <details className="my-5">
        <summary>{kind === 'GLOBAL' ? (es ? 'Simular factura global diaria' : 'Simulate daily global invoice') : es ? 'Simular PPD, pagos, anticipos o notas' : 'Simulate PPD, payments, advances or credits'}</summary>
        <p className={styles.warning}>{es ? 'Simulación sin validez fiscal. Se puede anular y conservar el historial. Revisar con contador.' : 'Simulation only. No tax validity. You can void it and keep the history. Review with your accountant.'}</p>
        <form className="space-y-3" onChange={() => { setPreview(undefined); setError(''); }} onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const input: SimulationInput = { kind, orders: orderId ? [orderId] : [], configId: String(form.get('issuer')),
                ...(kind === 'GLOBAL' ? { day: String(form.get('day')), card: form.get('card') as '04' | '28' || undefined } : {}),
                ...(kind === 'PPD' || kind === 'ANTICIPO' ? { receiver: data } : {}),
                ...(usesPayment ? { movement, card: form.get('card') as '04' | '28' || undefined } : {}),
                ...(kind === 'ANTICIPO' ? { reason: String(form.get('reason')), unpriced: form.has('unpriced') ? true as const : undefined } : {}),
                ...(kind === 'NOTA' ? { creditForm: String(form.get('creditForm')), reason: String(form.get('reason')) } : {}),
                ...(kind === 'APLICACION' || kind === 'NOTA' ? { amount: String(form.get('amount')) } : {}) };
            start(async () => {
                setError('');
                const response = await simulateWorkshopDocument(input, preview?.revision);
                if (!response.ok) {
                    setPreview(undefined);
                    const lang = es ? 'es' : 'en';
                    setError([translateServerMessage(response.message, lang), ...response.issues.map(i =>
                        i.folio + ' · ' + translateServerMessage(i.reason, lang))].join('\n'));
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
                    <p>{es ? 'Corte diario. Plazo orientativo de 24 horas tras el cierre. Revisa las exclusiones y los cobros posteriores con el contador.' : 'Daily cutoff. Allow 24 hours after closing. Review exclusions and later payments with your accountant.'}</p>
                    <p>PUBLICO EN GENERAL · XAXX010101000 · 616 · S01 · {es ? 'CP del emisor' : 'Issuer postal code'} {configs.find(c => c.id === issuer)?.cpFiscal}</p>
                </> : <label>{es ? 'Documento' : 'Document'}
                    <select className={styles.input} value={kind} onChange={e => setKind(e.target.value as SimulationInput['kind'])}>
                        {available?.includes('ANTICIPO') && <option value="ANTICIPO">{es ? 'Anticipo fiscal' : 'Tax advance'}</option>}
                        {available?.includes('APLICACION') && <option value="APLICACION">{es ? 'Aplicar anticipo' : 'Apply advance'}</option>}
                        {available?.includes('NOTA') && <option value="NOTA">{es ? 'Nota de crédito' : 'Credit note'}</option>}
                        {available?.includes('PPD') && <option value="PPD">{es ? 'PPD · crédito autorizado' : 'PPD · approved credit'}</option>}
                        {available?.includes('PAGO') && <option value="PAGO">{es ? 'Complemento de pago' : 'Payment receipt'}</option>}
                    </select>
                </label>}
                <label>{es ? 'Emisor' : 'Issuer'}<select required className={styles.input} name="issuer" value={issuer} onChange={e => setIssuer(e.target.value)}>
                    {configs.map(c => <option key={c.id} value={c.id}>{c.rfc}</option>)}
                </select></label>
                {kind === 'ANTICIPO' && <>
                    <label><input type="checkbox" name="unpriced" required/> {es ? 'Al cobrar se desconocía el servicio o el precio. Revisar con contador.' : 'The service or price was undetermined at payment. Review with accountant.'}</label>
                    <label>{es ? 'Justificación' : 'Reason'}<input required minLength={10} maxLength={500} className={styles.input} name="reason"/></label>
                </>}
                {kind === 'PAGO' && <p>{es ? 'Elige el siguiente abono. Plazo de referencia, quinto día natural del mes siguiente al pago.' : 'Choose the next payment. Reference deadline is the fifth calendar day of the next month.'}</p>}
                {kind === 'NOTA' && <label>{es ? 'Forma de pago SAT del egreso · revisar con contador' : 'SAT credit payment form · review with accountant'}
                    <input name="creditForm" className={styles.input} required inputMode="numeric" pattern="[0-9]{2}"/>
                </label>}
                {kind === 'NOTA' && <label>{es ? 'Motivo del egreso' : 'Reason for credit'}
                    <input required minLength={10} maxLength={500} className={styles.input} name="reason"/>
                </label>}
                {(kind === 'APLICACION' || kind === 'NOTA') && <label>{es ? 'Importe a aplicar' : 'Amount to apply'}
                    <input required type="number" step="0.01" min="0.01" className={styles.input} name="amount"/>
                </label>}
                {(kind === 'PPD' || kind === 'ANTICIPO') && <ReceiverInputs es={es} data={data} set={setData}/>}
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
                {error && <p role="alert" className={styles.danger + " whitespace-pre-line"}>{error}</p>}
                {preview?.id ? <p>{es ? 'Simulación guardada' : 'Simulation saved'} · {preview.id}</p> :
                    <button disabled={pending || !configs.length} className={styles.button}>
                        {preview ? (es ? 'Confirmar simulación' : 'Confirm simulation') : (es ? 'Ver simulación' : 'Preview simulation')}
                    </button>}
            </fieldset>
        </form>
    </details>;
}

export function VoidSimulation({ es, id, reason, date }: {
    es: boolean; id: string; reason: string | null; date: string | null;
}) {
    const router = useRouter();
    const [pending, start] = useTransition();
    const [error, setError] = useState('');
    if (date) return <p>{es ? 'Simulación anulada' : 'Voided simulation'} · {date} · {reason}</p>;
    return <form className="space-y-2" onSubmit={event => {
        event.preventDefault();
        const note = String(new FormData(event.currentTarget).get('reason'));
        start(async () => {
            const response = await voidWorkshopSimulation(id, note);
            if (!response.ok) setError(translateServerMessage(response.message, es ? 'es' : 'en'));
            else router.refresh();
        });
    }}>
        <label>{es ? 'Motivo de anulación de la simulación' : 'Reason to void the simulation'}
            <input className={styles.input} name="reason" required minLength={10} maxLength={500}/>
        </label>
        <button className={styles.button} disabled={pending}>{es ? 'Anular simulación' : 'Void simulation'}</button>
        {error && <p role="alert">{error}</p>}
    </form>;
}
