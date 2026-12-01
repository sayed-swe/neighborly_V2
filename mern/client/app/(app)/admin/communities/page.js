'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, Check, Pencil, Plus, X } from 'lucide-react';
import { api, parseError } from '@/lib/api';
import { Alert, Button, Field, Spinner, useToast } from '@/components/ui';
import Modal from '@/components/Modal';

const emailsFrom = (s) => s.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);

/** Create or edit a building and choose who may verify its residents. */
function BuildingForm({ building, onClose, onSaved }) {
  const toast = useToast();
  const [v, setV] = useState({
    name: building?.name ?? '', address: building?.address ?? '', areaName: building?.areaName ?? '', description: building?.description ?? '',
    requireProof: building?.requireProof ?? true, active: building?.active ?? true, managers: building?.managers.map((m) => m.email).join(', ') ?? '',
  });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV((c) => ({ ...c, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  async function save(e) {
    e.preventDefault();
    setBusy(true); setErrors({});
    const body = { name: v.name.trim(), address: v.address.trim(), areaName: v.areaName.trim(), description: v.description.trim(), requireProof: v.requireProof, managerEmails: emailsFrom(v.managers) };
    try {
      if (building) await api.patch(`/communities/admin/${building.id}`, { ...body, active: v.active });
      else await api.post('/communities/admin', body);
      toast(building ? 'Building updated' : 'Building created');
      onSaved();
    } catch (err) {
      const p = parseError(err);
      setErrors(Object.keys(p.fields ?? {}).length ? Object.fromEntries(Object.entries(p.fields).map(([k, m]) => [k.split('.')[0], m])) : { _: p.message });
    }
    setBusy(false);
  }
  return (
    <Modal title={building ? `Edit ${building.name}` : 'New building'} onClose={onClose}
      footer={<Button className="btn btn-primary btn-block" loading={busy} onClick={save}>{building ? 'Save changes' : 'Create building'}</Button>}>
      <form onSubmit={save} noValidate>
        {errors._ && <Alert kind="error">{errors._}</Alert>}
        <Field label="Building or community name" value={v.name} onChange={set('name')} error={errors.name} placeholder="e.g. Lake View Apartments" />
        <Field label="Full address" value={v.address} onChange={set('address')} error={errors.address} placeholder="House 12, Road 27, Dhanmondi, Dhaka" />
        <Field label="Area" value={v.areaName} onChange={set('areaName')} placeholder="e.g. Dhanmondi 27" />
        <Field label="Managers (owner, caretaker or service provider)" value={v.managers} onChange={set('managers')} error={errors.managerEmails}
          hint="Neighborly account emails, separated by commas. Only these people can approve residents for this building." placeholder="owner@example.com" />
        <Field as="textarea" label={<>About the building <span className="tiny muted">optional</span></>} value={v.description} onChange={set('description')} maxLength={500} />
        <label className="check" style={{ marginTop: 14 }}><input type="checkbox" checked={v.requireProof} onChange={set('requireProof')} /> <span>Applicants must upload proof of residence</span></label>
        {building && <label className="check" style={{ marginTop: 10 }}><input type="checkbox" checked={v.active} onChange={set('active')} /> <span>Open (unticked hides the building and its private space)</span></label>}
      </form>
    </Modal>
  );
}

/** Approve or reject a building an owner registered. Rejection needs a reason the owner will see. */
function Decide({ building, approve, onClose, onSaved }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!approve && note.trim().length < 5) { setError('Tell the owner why, in a few words'); return; }
    setBusy(true); setError('');
    try {
      await api.patch(`/communities/admin/${building.id}`, approve ? { approval: 'approved' } : { approval: 'rejected', approvalNote: note.trim() });
      toast(approve ? 'Building approved' : 'Building rejected');
      onSaved();
    } catch (err) { const p = parseError(err); setError(p.fields?.approvalNote ?? p.message); setBusy(false); }
  }
  const owner = building.managers[0];
  return (
    <Modal title={`${approve ? 'Approve' : 'Reject'} ${building.name}`} onClose={onClose}
      footer={<Button className={`btn ${approve ? 'btn-primary' : 'btn-danger'} btn-block`} loading={busy} onClick={save}>{approve ? 'Approve building' : 'Reject building'}</Button>}>
      <p className="small">{building.address}</p>
      {owner && <p className="small muted">Registered by {owner.name} ({owner.email}){owner.emailVerified ? '' : ' · email not confirmed yet'}</p>}
      {approve
        ? <p className="small">The owner can then verify residents and add caretakers for this building only. They get no other admin rights.</p>
        : <Field as="textarea" label="Reason (the owner sees this)" value={note} onChange={(e) => setNote(e.target.value)} error={error} maxLength={500} />}
      {approve && error && <Alert kind="error">{error}</Alert>}
    </Modal>
  );
}

export default function AdminBuildings() {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // building, or {} for new
  const [deciding, setDeciding] = useState(null); // { building, approve }
  const load = useCallback(() => api.get('/communities/admin').then(({ data }) => setList(data.communities)).catch((e) => { setError(parseError(e).message); setList([]); }), []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="admin-page">
      <div className="toolbar">
        <p className="small muted" style={{ flex: 1 }}>Each building is a private space. Its managers verify who lives there; only verified residents can see it.</p>
        <button className="btn btn-primary btn-sm" onClick={() => setEditing({})}><Plus size={16} /> New building</button>
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      {!list ? <Spinner /> : list.length === 0 ? <p className="card card-pad muted">No buildings yet. Create one and assign its owner as manager.</p> : (
        <div className="table-wrap card">
          <table className="table">
            <thead><tr><th>Building</th><th>Managers</th><th>Residents</th><th>Waiting</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className={c.active ? '' : 'is-suspended'}>
                  <td><strong><Link href={`/communities/${c.id}`} className="link-plain"><Building2 size={14} style={{ verticalAlign: '-2px' }} /> {c.name}</Link></strong>
                    {c.approval === 'pending' && <span className="badge badge-sun" style={{ marginLeft: 6 }}>Awaiting approval</span>}
                    {c.approval === 'rejected' && <span className="badge badge-danger" style={{ marginLeft: 6 }}>Rejected</span>}
                    <span className="tiny muted" style={{ display: 'block' }}>{c.address} · code {c.code}{c.active ? '' : ' · closed'}</span></td>
                  <td className="small">{c.managers.length ? c.managers.map((m) => m.name).join(', ') : <span className="muted">None yet</span>}</td>
                  <td>{c.counts.verified ?? 0}</td>
                  <td>{c.counts.pending ? <span className="badge badge-sun">{c.counts.pending}</span> : 0}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {c.approval !== 'approved' && <button className="btn btn-primary btn-sm" onClick={() => setDeciding({ building: c, approve: true })}><Check size={14} /> Approve</button>}
                    {c.approval === 'pending' && <button className="btn btn-ghost btn-sm" onClick={() => setDeciding({ building: c, approve: false })}><X size={14} /> Reject</button>}
                    <button className="btn btn-ghost btn-sm" onClick={() => setEditing(c)}><Pencil size={14} /> Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {deciding && <Decide {...deciding} onClose={() => setDeciding(null)} onSaved={() => { setDeciding(null); load(); }} />}
      {editing && <BuildingForm building={editing.id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}
