import { Check, Clock, FileText, ShieldCheck, X } from 'lucide-react';

/** Submitted → Being verified → Verified, with the current step highlighted. */
export default function StatusSteps({ status = 'draft' }) {
  const failed = ['rejected', 'revoked', 'expired', 'withdrawn'].includes(status);
  const reached = { draft: 0, pending: 1, info_requested: 1, verified: 3 }[status] ?? 2;
  const steps = [
    { icon: FileText, label: 'Application submitted' },
    { icon: status === 'info_requested' ? Clock : ShieldCheck, label: status === 'info_requested' ? 'More information needed' : 'Owner verifies you' },
    { icon: failed ? X : Check, label: failed ? { rejected: 'Not approved', revoked: 'Access ended', expired: 'Expired', withdrawn: 'Withdrawn' }[status] : 'Verified resident' },
  ];
  return (
    <ol className={`vsteps ${failed ? 'is-failed' : ''}`} aria-label="Verification status">
      {steps.map(({ icon: Icon, label }, i) => {
        const state = i < reached ? 'done' : i === reached ? 'current' : 'todo';
        return (
          <li key={label} className={`vstep is-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="vstep-dot"><Icon size={15} /></span>
            <span className="vstep-label">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
