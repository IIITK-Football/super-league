import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LeagueProvider } from './context/LeagueContext';
import { TopNavbar } from './components/TopNavbar';
import { Loader } from './components/Loader';
import { useLocation } from 'react-router-dom';
import { Login } from './pages/Login';
import { ResetPassword } from './pages/ResetPassword';
import { GlobalAuthRedirect } from './components/GlobalAuthRedirect';

// Pages
import { Home } from './pages/Home';
import { Standings } from './pages/Standings';
import { Teams } from './pages/Teams';
import { Fantasy } from './pages/Fantasy';
import { Leaderboard } from './pages/Leaderboard';
import { ArticleView } from './pages/ArticleView';
import { AdminLogin } from './pages/AdminLogin';
import { Onboarding } from './pages/Onboarding';
import { UserProfile } from './pages/UserProfile'; // <-- FIXED: Added this missing import!

// Additional Section Pages
import { Matches } from './pages/Matches';
import { Vault } from './pages/Vault';
import { Rules } from './pages/Rules';
import { LeagueLanding } from './pages/LeagueLanding';
import { TeamBuilder } from './pages/TeamBuilder';
import { RoleWorkspace } from './pages/RoleWorkspace';
import { DesignFoundations } from './pages/design/DesignFoundations';
import { LEGACY_REDIRECTS, LegacyRedirect } from './routes/legacyRedirects';
import { DivisionHomeRoute } from './pages/DivisionHomeRoute';
import { SectionGate } from './pages/SectionGate';
import MatchTimeline from './components/MatchTimeline';

import { useEffect } from 'react';
import { useLeague } from './context/LeagueContext';
// A smart wrapper to protect routes that require login
function ProtectedRoute({ children }) {
  const { user, profile, loading } = useAuth();
  const location = useLocation();

  if (loading) return <div className="min-h-screen bg-black flex justify-center items-center"><Loader /></div>;
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
  
  if (!profile?.nickname || !profile?.wc_team_flair) return <Onboarding />;

  const isWc = location.pathname === '/wc';

  return (
    <div className={`min-h-screen pt-24 pb-12 px-4 sm:px-6 mx-auto ${isWc ? 'max-w-full' : 'max-w-7xl'}`}>
      <TopNavbar />
      <main className="animate-in fade-in duration-500">{children}</main>
    </div>
  );
}

// A wrapper for public routes (so they still get the Navbar)
function PublicRoute({ children }) {
  return (
    <div className="min-h-screen pt-24 pb-12 px-4 sm:px-6 mx-auto max-w-7xl">
      <TopNavbar />
      <main className="animate-in fade-in duration-500">{children}</main>
    </div>
  );
}

function WcRoute() {
  const { setFantasySection } = useLeague();
  
  useEffect(() => {
    setFantasySection('fifa');
  }, [setFantasySection]);

  return <Fantasy />;
}

function LeagueDashboardRoute() {
  return <PublicRoute><DivisionHomeRoute><Home /></DivisionHomeRoute></PublicRoute>;
}

function AuthenticatedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="min-h-screen bg-black" />;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}


function App() {
  return (
    <AuthProvider>
      <LeagueProvider>
        <BrowserRouter>
        <GlobalAuthRedirect />
          <Routes>
            {/* Admin Routes (No Standard Navbar) */}
            <Route path="/login" element={<Login />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            {/* Unlinked review page for the design system; the explicit route wins over "/:division". */}
            <Route path="/design" element={<DesignFoundations />} />
            <Route path="/hq-login" element={<AdminLogin />} />
            {LEGACY_REDIRECTS.map(({ from, to }) => <Route key={from} path={from} element={<LegacyRedirect to={to} />} />)}

            {/* Public App Routes */}
            <Route path="/" element={<LeagueLanding />} />
            <Route path="/:division" element={<LeagueDashboardRoute />} />
            <Route path="/:division/:season" element={<LeagueDashboardRoute />} />
            <Route path="/team-builder" element={<RoleWorkspace requiredRole="captain" />} />
            <Route path="/editor" element={<RoleWorkspace requiredRole="editor" />} />
            <Route path="/dictator" element={<RoleWorkspace requiredRole="dictator" />} />
            <Route path="/standings" element={<Navigate to="/standings/super-league" replace />} />
            <Route path="/standings/:division" element={<PublicRoute><SectionGate section="standings"><Standings /></SectionGate></PublicRoute>} />
            <Route path="/teams" element={<PublicRoute><SectionGate section="teams"><Teams /></SectionGate></PublicRoute>} />
            
            {/* Navigation Sections */}
            <Route path="/matches" element={<PublicRoute><SectionGate section="fixtures"><Matches /></SectionGate></PublicRoute>} />
            <Route path="/matches/:id" element={<PublicRoute><MatchTimeline /></PublicRoute>} />
            <Route path="/vault" element={<PublicRoute><SectionGate section="news"><Vault /></SectionGate></PublicRoute>} />
            <Route path="/rules" element={<PublicRoute><SectionGate section="rules"><Rules /></SectionGate></PublicRoute>} />
            
            {/* Note the :id syntax! This catches /article/12345 */}
            <Route path="/article/:id" element={<PublicRoute><SectionGate section="news"><ArticleView /></SectionGate></PublicRoute>} />

            <Route path="/wc" element={<PublicRoute><WcRoute /></PublicRoute>} />
            
            {/* Protected Routes (Require Login/Profile) */}
            <Route path="/fantasy" element={<ProtectedRoute><SectionGate section="fantasy"><Fantasy /></SectionGate></ProtectedRoute>} />
            <Route path="/leaderboard" element={<ProtectedRoute><SectionGate section="stats"><Leaderboard /></SectionGate></ProtectedRoute>} />
            <Route path="/profile" element={<ProtectedRoute><UserProfile /></ProtectedRoute>} />
            
            {/* Catch-all for bad URLs */}
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </BrowserRouter>
      </LeagueProvider>
    </AuthProvider>
  );
}

export default App;
