'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { BadgeCheck, EyeOff, MailCheck, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/AuthProvider';
import { PENDING_MESSAGE } from '@/lib/communities';
import { Alert, Spinner } from '@/components/ui';
import Logo from '@/components/Logo';
import ApplicationForm from '@/components/communities/ApplicationForm';
import StatusSteps from '@/components/communities/StatusSteps';

function Join() {
  const { status, user } = useAuth();
  const preset = useSearchParams().get('community') ?? undefined;
  const [done, setDone] = useState(null); // { email } once submitted

  if (status === 'loading') return <div className="page-loader"><Spinner size={26} /></div>;
  const signedIn = status === 'authenticated' || status === 'offline';

  return (
    <div className="join">
      <header className="join-top">
        <Logo href={signedIn ? '/home' : '/'} />
        {signedIn
          ? <Link href="/communities" className="link small">Your buildings</Link>
          : <span className="small muted">Already a member? <Link href="/login?next=/join" className="link">Sign in</Link></span>}
      </header>

      <main id="main" className="join-main">
        <section className="join-intro">
          <h1>Join Your Neighborhood</h1>
          <p className="join-lede">
            Your building’s notices, posts and resident list are private. To keep them that way, the apartment owner or the building’s
            authorised manager confirms that you really live there before you can see them.
          </p>
          <ul className="join-why">
            <li><ShieldCheck size={18} /> Only verified residents of a building see its private posts and announcements.</li>
            <li><EyeOff size={18} /> Your ID number is encrypted; the owner only sees its last 4 digits.</li>
            <li><BadgeCheck size={18} /> Once approved, you get a resident ID for that building, and only that building.</li>
          </ul>
        </section>

        <div className="join-card card">
          {done ? (
            <div className="join-done" role="status">
              <span className="auth-state-ico"><MailCheck size={30} /></span>
              {done.email ? (
                <>
                  <h2>Check your email</h2>
                  <p>If this email can be registered, we’ve sent a confirmation link to <strong className="text-ink">{done.email}</strong>. It expires in 24 hours.</p>
                  <ol className="small muted" style={{ textAlign: 'left', paddingLeft: 20 }}>
                    <li>Confirm your email to sign in.</li>
                    <li>Choose your building. Your home details are already filled in.</li>
                    <li>The building’s owner verifies you, then its private space opens.</li>
                  </ol>
                  <Link className="btn btn-primary" href="/login?next=/join">Go to sign in</Link>
                </>
              ) : (
                <>
                  <h2>Application submitted</h2>
                  <StatusSteps status="pending" />
                  <Alert kind="info" title="Pending verification">{PENDING_MESSAGE}</Alert>
                  <Link className="btn btn-primary" href="/communities">See your application status</Link>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="join-card-head">
                <StatusSteps status="draft" />
                {signedIn && <p className="small muted">Applying as <strong className="text-ink">{user.name}</strong> ({user.email})</p>}
              </div>
              <ApplicationForm mode={signedIn ? 'apply' : 'join'} presetCommunity={preset}
                onDone={(_res, data) => { setDone({ email: signedIn ? null : data.email }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
              {!signedIn && <p className="auth-switch">Already a member? <Link href="/login?next=/join" className="link">Sign in</Link></p>}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

export default function JoinPage() {
  return <Suspense><Join /></Suspense>;
}
