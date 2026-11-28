import Logo from '@/components/Logo';
import { AuthAside, AuthFoot, AuthLanguageSwitch } from '@/components/AuthChrome';

export default function AuthLayout({ children }) {
  return (
    <div className="auth">
      <main id="main" className="auth-main">
        <div className="auth-top"><Logo /><AuthLanguageSwitch /></div>
        <div className="auth-form">{children}</div>
        <AuthFoot />
      </main>
      <AuthAside />
    </div>
  );
}
