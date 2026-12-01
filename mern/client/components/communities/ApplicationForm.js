'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, FileText, KeyRound, Lock, Upload, UserRound, X } from 'lucide-react';
import { api, parseError } from '@/lib/api';
import { submitApplication } from '@/lib/communities';
import { Alert, Button, Field, PasswordField } from '@/components/ui';

const dateOnly = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const today = () => new Date().toISOString().slice(0, 10);

/** One titled block of the form. */
function Section({ icon: Icon, n, title, hint, children }) {
  return (
    <section className="jform-section" aria-labelledby={`js-${n}`}>
      <header className="jform-head">
        <span className="jform-n" aria-hidden="true">{n}</span>
        <div><h2 id={`js-${n}`}><Icon size={18} /> {title}</h2>{hint && <p className="small muted">{hint}</p>}</div>
      </header>
      <div className="jform-body">{children}</div>
    </section>
  );
}

/**
 * mode:
 *  'join'   signed out: Resident Registration. Creates the account with home details; no building,
 *           proof file or rental end date (the building is chosen after signing in)
 *  'apply'  signed in: apply to a building, pre-filled from the registration details
 *  'update' answering a manager's request for more information
 */
export default function ApplicationForm({ mode, initial = {}, applicationId, presetCommunity, onDone }) {
  const [communities, setCommunities] = useState(null);
  const [v, setV] = useState({
    name: '', email: '', password: '', confirm: '', phone: initial.phone ?? '', nid: '',
    communityId: initial.community?.id ?? presetCommunity ?? '', unit: initial.unit ?? '', address: initial.address ?? '',
    ownerName: initial.ownerName ?? '', ownerContact: initial.ownerContact ?? '',
    rentalStart: dateOnly(initial.rentalStart), notes: initial.notes ?? '', consent: false,
  });
  const [nidOnFile, setNidOnFile] = useState(false);
  const registering = mode === 'join';
  const [file, setFile] = useState(null);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const set = (k) => (e) => setV((cur) => ({ ...cur, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  useEffect(() => {
    if (registering) return;
    api.get('/communities/directory').then(({ data }) => setCommunities(data.communities)).catch(() => setCommunities([]));
    if (mode !== 'apply') return;
    // Pre-fill from the details given at registration
    api.get('/communities/mine').then(({ data }) => {
      const r = data.residence;
      if (!r) return;
      setNidOnFile(Boolean(r.nidOnFile));
      setV((cur) => ({
        ...cur, phone: cur.phone || r.phone || '', unit: cur.unit || r.unit || '', address: cur.address || r.address || '',
        ownerName: cur.ownerName || r.ownerName || '', ownerContact: cur.ownerContact || r.ownerContact || '', rentalStart: cur.rentalStart || dateOnly(r.rentalStart),
      }));
    }).catch(() => {});
  }, [mode, registering]);
  const building = useMemo(() => communities?.find((c) => String(c.id) === String(v.communityId)), [communities, v.communityId]);
  const needsProof = !registering && building?.requireProof && !(mode === 'update' && initial.hasDocument);
  const nidOptional = mode === 'apply' && nidOnFile;

  function check() {
    const e = {};
    if (mode === 'join') {
      if (v.name.trim().length < 2) e.name = 'Enter your full name';
      if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) e.email = 'Enter a valid email address';
      if (v.password.length < 10) e.password = 'Use at least 10 characters';
      if (v.confirm !== v.password) e.confirm = 'Passwords don’t match';
    }
    if (!/^\+?\d{7,15}$/.test(v.phone.replace(/[\s-]/g, ''))) e.phone = 'Enter a valid phone number, e.g. 01712-345678';
    if (!(nidOptional && !v.nid.trim()) && !/^[A-Za-z0-9-]{6,30}$/.test(v.nid.trim())) e.nid = mode === 'update' ? 'Enter your ID number again to confirm it' : 'Enter your NID, birth registration or passport number';
    if (!registering && !v.communityId) e.communityId = 'Choose your building';
    if (!v.unit.trim()) e.unit = 'Enter your apartment or unit number';
    if (v.address.trim().length < 5) e.address = 'Enter your full address';
    if (v.ownerName.trim().length < 2) e.ownerName = 'Enter the owner’s name';
    if (v.ownerContact.trim().length < 5) e.ownerContact = 'Enter the owner’s phone or email';
    if (!v.rentalStart) e.rentalStart = 'When did you move in?';
    if (needsProof && !file) e.proof = 'Upload your rental agreement or another proof of residence';
    if (!v.consent) e.consent = 'Please confirm to continue';
    return e;
  }

  async function submit(ev) {
    ev.preventDefault();
    setError('');
    const e = check();
    setErrors(e);
    if (Object.keys(e).length) { setError('Please check the highlighted fields.'); document.querySelector('[aria-invalid="true"]')?.focus(); return; }
    setBusy(true);
    // Only the fields this step accepts are sent
    const home = { phone: v.phone.trim(), unit: v.unit.trim(), address: v.address.trim(), ownerName: v.ownerName.trim(), ownerContact: v.ownerContact.trim(), rentalStart: v.rentalStart };
    const data = registering
      ? { name: v.name.trim(), email: v.email.trim(), password: v.password, nid: v.nid.trim(), ...home }
      : { communityId: v.communityId, ...home, notes: v.notes.trim(), ...(v.nid.trim() && { nid: v.nid.trim() }) };
    try {
      const { data: res } = await submitApplication({ mode, id: applicationId, data, file });
      onDone?.(res, data);
    } catch (err) {
      const p = parseError(err);
      setErrors(p.fields ?? {});
      setError(p.fields && Object.keys(p.fields).length ? 'Please check the highlighted fields.' : p.message);
      setBusy(false);
    }
  }

  return (
    <form className="jform" onSubmit={submit} noValidate>
      {error && <Alert kind="error">{error}</Alert>}

      <Section icon={UserRound} n={1} title="About you" hint={mode === 'join' ? 'This creates your Neighborly account. We’ll email you a link to confirm it.' : 'Your ID number is encrypted. Managers only ever see its last 4 digits.'}>
        {mode === 'join' && (
          <>
            <div className="field-row" style={{ marginTop: 0 }}>
              <Field label="Full name" autoComplete="name" value={v.name} onChange={set('name')} error={errors.name} placeholder="e.g. Nusrat Jahan" />
              <Field label="Email address" type="email" autoComplete="email" inputMode="email" value={v.email} onChange={set('email')} error={errors.email} placeholder="you@example.com" />
            </div>
            <div className="field-row">
              <PasswordField label="Password" autoComplete="new-password" showStrength value={v.password} onChange={set('password')} error={errors.password} />
              <PasswordField label="Confirm password" autoComplete="new-password" value={v.confirm} onChange={set('confirm')} error={errors.confirm} />
            </div>
          </>
        )}
        <div className="field-row" style={mode === 'join' ? undefined : { marginTop: 0 }}>
          <Field label="Phone number" type="tel" inputMode="tel" autoComplete="tel" value={v.phone} onChange={set('phone')} error={errors.phone} placeholder="01712-345678" />
          <Field label={nidOptional ? <>National ID number <span className="tiny muted">on file</span></> : 'National ID number'} autoComplete="off" value={v.nid} onChange={set('nid')} error={errors.nid}
            hint={nidOptional ? 'Already saved from your registration. Leave blank to use it.' : 'NID, birth registration or passport number'}
            placeholder={mode === 'update' && initial.nid ? `Ends in ${initial.nid.slice(-4)}` : 'e.g. 1990123456789'} />
        </div>
      </Section>

      <Section icon={Building2} n={2} title="Your home" hint={registering ? 'After you confirm your email, you choose your building and its owner verifies you.' : 'Choose the building you live in. Only its owner or caretaker can approve you, and you’ll only see that building.'}>
        {!registering && <Field as="select" label="Community or apartment building" value={v.communityId} onChange={set('communityId')} error={errors.communityId} disabled={mode === 'update' || !communities}>
          <option value="" disabled>{communities ? (communities.length ? 'Choose your building…' : 'No buildings are open for applications yet') : 'Loading buildings…'}</option>
          {communities?.map((c) => <option key={c.id} value={c.id}>{c.name}{c.areaName ? ` · ${c.areaName}` : ''}</option>)}
        </Field>}
        {building?.address && <p className="tiny muted jform-note"><Building2 size={13} /> {building.address}</p>}
        <div className="field-row" style={registering ? { marginTop: 0 } : undefined}>
          <Field label="Apartment or unit number" value={v.unit} onChange={set('unit')} error={errors.unit} placeholder="e.g. 4B" />
          <Field label="Moved in on" type="date" max={today()} value={v.rentalStart} onChange={set('rentalStart')} error={errors.rentalStart} />
        </div>
        <Field label="Complete residential address" autoComplete="street-address" value={v.address} onChange={set('address')} error={errors.address} placeholder="House, road, area, city" />
      </Section>

      <Section icon={KeyRound} n={3} title="Apartment owner" hint="So the person verifying you can check with them if needed.">
        <div className="field-row" style={{ marginTop: 0 }}>
          <Field label="Owner’s name" value={v.ownerName} onChange={set('ownerName')} error={errors.ownerName} placeholder="e.g. Karim Chowdhury" />
          <Field label="Owner’s phone or email" value={v.ownerContact} onChange={set('ownerContact')} error={errors.ownerContact} placeholder="01811-222333" />
        </div>
      </Section>

      {!registering && <Section icon={FileText} n={4} title="Proof of residence" hint={building && !building.requireProof ? 'Optional for this building, but it speeds up verification.' : 'A rental agreement, or a utility bill in your name at this address.'}>
        <div className={`jform-file ${errors.proof ? 'is-invalid' : ''}`}>
          <input ref={fileRef} id="proof" type="file" accept="application/pdf,image/jpeg,image/png" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
          {file ? (
            <span className="jform-file-name"><FileText size={18} /> <span>{file.name}</span> <span className="tiny muted">{(file.size / 1024 / 1024).toFixed(1)} MB</span>
              <button type="button" className="icon-btn" onClick={() => setFile(null)} aria-label="Remove file"><X size={16} /></button></span>
          ) : (
            <button type="button" className="btn" onClick={() => fileRef.current?.click()} aria-describedby={errors.proof ? 'proof-err' : 'proof-hint'}>
              <Upload size={16} /> {mode === 'update' && initial.hasDocument ? 'Replace file (optional)' : 'Choose file'}
            </button>
          )}
          <p className="tiny muted" id="proof-hint"><Lock size={12} /> PDF, JPEG or PNG, up to 5 MB. Stored encrypted; only this building’s managers can open it, and it’s deleted 30 days after a decision.</p>
          {errors.proof && <p className="field-error" id="proof-err" role="alert">{errors.proof}</p>}
        </div>
        <Field as="textarea" label={<>Anything else the owner should know <span className="tiny muted">optional</span></>} value={v.notes} onChange={set('notes')} maxLength={1000}
          placeholder="e.g. I share the flat with my sister, who is the lease holder." />
      </Section>}

      <div className="jform-submit">
        <label className="check">
          <input type="checkbox" checked={v.consent} onChange={set('consent')} aria-invalid={errors.consent ? 'true' : undefined} />
          <span>{registering ? 'The details are true, and I agree that the owner of the building I apply to can see them to verify me.' : 'The details are true, and I agree that this building’s owner or caretaker can see them to verify me.'}</span>
        </label>
        {errors.consent && <p className="field-error" role="alert">{errors.consent}</p>}
        <Button type="submit" className="btn btn-primary btn-lg btn-block" loading={busy}>
          {mode === 'update' ? 'Send updated application' : registering ? 'Create resident account' : 'Submit application'}
        </Button>
      </div>
    </form>
  );
}
