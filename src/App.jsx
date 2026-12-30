import React, { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './context/AuthContext';
import LoginScreen from './features/auth/LoginScreen';
import { trackVoiceUsage } from './lib/voiceUsageService';
import './index.css';

const AttenderWorkspace = lazy(() => import('./features/attender/AttenderWorkspace'));
const AdminDashboard = lazy(() => import('./features/admin/AdminDashboard'));

function LoadingFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
      <div className="flex items-center space-x-3">
        <div className="w-5 h-5 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
        <span className="text-sm font-medium">Loading Workspace...</span>
      </div>
    </div>
  );
}

// Protected Route Wrapper
function ProtectedRoute({ children, requiredRole }) {
  const auth = useAuth() || {};
  const { user, logout, loading } = auth;
  
  if (loading) {
    return <LoadingFallback />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }
  
  if (!user.role) {
    if (typeof logout === 'function') logout();
    return <Navigate to="/login" replace />;
  }

  if (requiredRole && user.role !== requiredRole && user.role !== 'admin') {
    return <Navigate to={`/${user.role}`} replace />;
  }
  
  return children;
}

function AppRoutes() {
  const auth = useAuth() || {};
  const { user, logout, loading } = auth;

  useEffect(() => {
    const name = String(user?.name || '').trim();
    if (name) trackVoiceUsage('seen', name);
  }, [user?.name]);

  useEffect(() => {
    const TARGET_DATE = '2026-12-30';
    const currentScriptSrc =
      document.querySelector('script[type="module"][src]')?.getAttribute('src') || '';

    const checkForUpdate = async () => {
      try {
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const localDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        if (localDate !== TARGET_DATE || !currentScriptSrc) return;
        const res = await fetch(`/index.html?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const html = await res.text();
        const match = html.match(/<script[^>]*type=["']module["'][^>]*src=["']([^"']+)["']/i);
        const latestScriptSrc = match?.[1] || '';
        if (latestScriptSrc && latestScriptSrc !== currentScriptSrc) {
          window.location.reload();
        }
      } catch {}
    };

    const intervalId = window.setInterval(() => {
      void checkForUpdate();
    }, 10 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void checkForUpdate();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (loading) {
    return <LoadingFallback />;
  }

  return (
    <div className="app-container">
      <Suspense fallback={<LoadingFallback />}>
        <Routes>
          <Route path="/login" element={user && user.role ? <Navigate to={`/${user.role}`} replace /> : <LoginScreen />} />
          
          <Route path="/attender" element={
            <ProtectedRoute requiredRole="attender">
              <AttenderWorkspace attenderId={user?.id} attenderName={user?.name} onExit={logout} />
            </ProtectedRoute>
          } />

          <Route path="/data_entry" element={
            <ProtectedRoute requiredRole="data_entry">
              <AttenderWorkspace
                attenderId={user?.id}
                attenderName={user?.name}
                isDataEntry={true}
                operatorUser={user}
                onExit={logout}
              />
            </ProtectedRoute>
          } />
          
          <Route path="/admin" element={
            <ProtectedRoute requiredRole="admin">
              <AdminDashboard onExit={logout} />
            </ProtectedRoute>
          } />
          
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Suspense>
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Toaster position="top-center" containerStyle={{ zIndex: 999999 }} />
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
