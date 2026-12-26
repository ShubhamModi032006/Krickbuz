import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { PanelSkeleton, ThemeProvider, ToastHost } from '@krikbuzz/ui';
import { AppLayout } from './app/AppLayout';
import { LoginPage, SignupPage } from './app/AuthPages';
import { MatchesPage } from './app/MatchesPage';
import { NotFoundPage } from './app/NotFoundPage';

const MatchCentrePage = lazy(() =>
  import('./app/MatchCentrePage').then((m) => ({ default: m.MatchCentrePage }))
);
const UiGalleryPage = lazy(() =>
  import('./pages/UiGalleryPage').then((m) => ({ default: m.UiGalleryPage }))
);

export function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <Suspense
          fallback={
            <AppLayout>
              <PanelSkeleton />
            </AppLayout>
          }
        >
          <Routes>
            <Route path="/" element={<MatchesPage />} />
            <Route path="/match/:id" element={<MatchCentrePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            {import.meta.env.DEV && <Route path="/__ui" element={<UiGalleryPage />} />}
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
      <ToastHost />
    </ThemeProvider>
  );
}
