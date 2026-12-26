import { Toaster, toast } from 'sonner';
import { useTheme } from '../theme/ThemeProvider';

export { toast };

export function ToastHost() {
  const { resolved } = useTheme();
  return (
    <Toaster
      theme={resolved}
      position="bottom-right"
      toastOptions={{
        style: {
          background: 'var(--bg-elevated)',
          color: 'var(--text-primary)',
          border: '1px solid var(--border-subtle)',
        },
      }}
    />
  );
}
