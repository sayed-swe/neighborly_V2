'use client';
import { useEffect } from 'react';
import { AuthProvider } from '@/lib/AuthProvider';
import { ToastProvider } from '@/components/ui';
import { watchSystemTheme } from '@/lib/theme';
import { LanguageProvider } from '@/lib/i18n';

export default function Providers({ children }) {
  useEffect(() => watchSystemTheme(), []);
  return (
    <LanguageProvider>
      <ToastProvider>
        <AuthProvider>{children}</AuthProvider>
      </ToastProvider>
    </LanguageProvider>
  );
}
