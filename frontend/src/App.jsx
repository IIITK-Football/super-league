import { lazy, Suspense, useEffect } from 'react';
import { settleBoot } from './lib/boot';
import { MotionConfig } from 'motion/react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LeagueProvider } from './context/LeagueContext';
import { TopNavbar } from './components/TopNavbar';
import { SiteShell } from './components/site/SiteShell';
import { useLocation } from 'react-router-dom';
import { Login } from './pages/Login';
import { ResetPassword } from './pages/ResetPassword';
import { TestMode } from './components/dev/TestMode';
import { ScrollManager } from './components/site/ScrollManager';
import { GlobalAuthRedirect } from './components/GlobalAuthRedirect';

// Pages
import { DivisionRedirect, OldSectionRedirect } from './routes/DivisionRedirect';
import { OLD_PAGES } from './lib/routes';
import { Standings } from './pages/Standings';
import { Teams } from './pages/Teams';
import { Leaderboard } from './pages/Leaderboard';
import { ArticleView } from './pages/ArticleView';
import { AdminLogin } from './pages/AdminLogin';
import { Onboarding } from './pages/Onboarding';
import { UserProfile } from './pages/UserProfile'; // <-- FIXED: Added this missing import!

// Additional Section Pages
import { Matches } from './pages/Matches';
import { Vault } from './pages/Vault';
import { Rules } from './pages/Rules';
import { HomePage } from './pages/home/HomePage';
import { LEGACY_REDIRECTS, LegacyRedirect } from './routes/legacyRedirects';
import { notePath } from './lib/siteVisit';
import { tabTitle } from './lib/share';
import { RecordSectionGate, SectionGate } from './pages/SectionGate';
import MatchTimeline from './components/MatchTimeline';
import { PageSkeleton } from './components/ui/states';
import { Button } from './components/ui';

// Pages most visitors never open load only when they are opened, so a phone downloads less for the league's pages:
// the World Cup archive, the workspaces, registration, fantasy and the design review.
const named = (load, name) => lazy(() => load().then((module) => ({ default: module[name] })));
const Fantasy = named(() => import('./pages/fantasy/Fantasy'), 'Fantasy');
const WorldCup = named(() => import('./pages/WorldCup'), 'WorldCup');
const ShareRedirect = named(() => import('./pages/ShareRedirect'), 'ShareRedirect');
const ShortLink = named(() => import('./pages/ShortLink'), 'ShortLink');
const RoleWorkspace = named(() => import('./pages/RoleWorkspace'), 'RoleWorkspace');
const DesignFoundations = named(() => import('./pages/design/DesignFoundations'), 'DesignFoundations');
const Privacy = named(() => import('./pages/Legal'), 'Privacy');
const Terms = named(() => import('./pages/Legal'), 'Terms');
const RegistrationPage = named(() => import('./pages/registration/RegistrationPage'), 'RegistrationPage');
const JoinTeam = named(() => import('./pages/registration/JoinTeam'), 'JoinTeam');
const ScorerInvite = named(() => import('./pages/ScorerInvite'), 'ScorerInvite');

// A smart wrapper to protect routes that require login
function ProtectedRoute({ children }) {
  const { user, profile, loading } = useAuth();
  const location = useLocation();

  if (loading) return <PageSkeleton label="Loading your account" />;
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
  
  if (!profile?.nickname) return <Onboarding />;

  return <SiteShell>{children}</SiteShell>;
}

// A wrapper for public routes (the site header and footer)
function PublicRoute({ children, width }) {
  return <SiteShell width={width}>{children}</SiteShell>;
}

function NotFound() {
  useEffect(() => { document.title = 'Page not found · Super League'; }, []);
  return (
    <PublicRoute>
      <section aria-labelledby="missing-page-title" className="mx-auto grid min-h-[56svh] max-w-3xl content-center py-12">
        <div className="grid items-center gap-6 border-y border-rule py-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-8 sm:py-8">
          <span aria-hidden="true" className="display-italic text-[clamp(3.75rem,16vw,6rem)] leading-none text-accent tabular-nums">404</span>
          <div className="border-t border-rule pt-5 sm:border-l sm:border-t-0 sm:pl-8 sm:pt-0">
            <h1 id="missing-page-title" className="display-italic m-0 text-prompt leading-tight text-fg">Page not found</h1>
            <p className="mb-0 mt-2 text-base text-fg-secondary">Check the address or return to the homepage.</p>
          </div>
        </div>
        <div className="mt-5">
          <Button variant="primary" href="/" arrow>Go to Home</Button>
        </div>
      </section>
    </PublicRoute>
  );
}

// The finished World Cup archive keeps its own look and navigation.
function ArchiveFrame({ children }) {
  return (
    <div className="min-h-svh pt-24 pb-12 px-[max(1rem,env(safe-area-inset-left))] sm:px-[max(1.5rem,env(safe-area-inset-left))] mx-auto max-w-7xl">
      <TopNavbar />
      <main>{children}</main>
    </div>
  );
}

// Remembers whether the visitor has moved between pages, for the home page's opening.
function VisitMemory() {
  const { pathname } = useLocation();
  notePath(pathname);
  return null;
}

// The tab title follows the page's link preview (one resolver for both); the site name stays until it answers.
function TabTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    let current = true;
    tabTitle(pathname).then((title) => { if (current && title) document.title = title; });
    return () => { current = false; };
  }, [pathname]);
  return null;
}

function AuthenticatedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <PageSkeleton label="Loading your account" />;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}


function App() {
  // After the first render the boot screen goes, unless the home opening is holding it to take it over.
  useEffect(() => { settleBoot(); }, []);
  return (
    <MotionConfig reducedMotion="user">
    <AuthProvider>
      <LeagueProvider>
        <BrowserRouter>
        <GlobalAuthRedirect />
          <ScrollManager />
          <VisitMemory />
          <TabTitle />
          <TestMode>
          <Suspense fallback={<PageSkeleton />}>
          <Routes>
            {/* Admin Routes (No Standard Navbar) */}
            <Route path="/login" element={<Login />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            {/* Unlinked review page for the design system; the explicit route wins over "/:division". */}
            <Route path="/design" element={<DesignFoundations />} />
            {/* Public legal pages: stable addresses Google's sign-in review and the footer link to. */}
            <Route path="/privacy" element={<PublicRoute width="narrow"><Privacy /></PublicRoute>} />
            <Route path="/terms" element={<PublicRoute width="narrow"><Terms /></PublicRoute>} />
            <Route path="/hq-login" element={<AdminLogin />} />
            <Route path="/s/:code" element={<ShortLink />} />
            <Route path="/go/:division" element={<ShareRedirect />} />
            <Route path="/go/:division/:season" element={<ShareRedirect />} />
            {LEGACY_REDIRECTS.map(({ from, to }) => <Route key={from} path={from} element={<LegacyRedirect to={to} />} />)}

            {/* Public App Routes */}
            {/* Every page of a division names its season: /<division>/<season>[/<page>] (D-12). */}
            <Route path="/" element={<HomePage />} />
            <Route path="/:division" element={<DivisionRedirect />} />
            <Route path="/:division/:season" element={<HomePage />} />
            <Route path="/:division/:season/fixtures" element={<PublicRoute><SectionGate section="fixtures"><Matches /></SectionGate></PublicRoute>} />
            <Route path="/:division/:season/bracket" element={<PublicRoute><SectionGate section="bracket"><Standings bracketOnly /></SectionGate></PublicRoute>} />
            <Route path="/:division/:season/standings" element={<PublicRoute><SectionGate section="standings"><Standings /></SectionGate></PublicRoute>} />
            <Route path="/:division/:season/teams" element={<PublicRoute><SectionGate section="teams"><Teams /></SectionGate></PublicRoute>} />
            <Route path="/:division/:season/teams/:team" element={<PublicRoute><SectionGate section="teams"><Teams /></SectionGate></PublicRoute>} />
            <Route path="/:division/:season/teams/:team/:player" element={<PublicRoute><SectionGate section="teams"><Teams /></SectionGate></PublicRoute>} />
            <Route path="/:division/:season/stats" element={<PublicRoute><SectionGate section="stats"><Leaderboard /></SectionGate></PublicRoute>} />
            <Route path="/:division/:season/news" element={<PublicRoute><SectionGate section="news"><Vault /></SectionGate></PublicRoute>} />
            <Route path="/:division/:season/rules" element={<PublicRoute width="narrow"><SectionGate section="rules"><Rules /></SectionGate></PublicRoute>} />
            <Route path="/:division/:season/registration" element={<PublicRoute><SectionGate section="registration"><RegistrationPage /></SectionGate></PublicRoute>} />
            <Route path="/:division/:season/fantasy" element={<PublicRoute><SectionGate section="fantasy"><Fantasy /></SectionGate></PublicRoute>} />
            <Route path="/captain/*" element={<RoleWorkspace requiredRole="captain" />} />
            <Route path="/join/:token" element={<PublicRoute width="narrow"><JoinTeam /></PublicRoute>} />
            <Route path="/j/:token" element={<PublicRoute width="narrow"><JoinTeam /></PublicRoute>} />
            <Route path="/invite/scorer/:token" element={<PublicRoute width="narrow"><ScorerInvite /></PublicRoute>} />
            <Route path="/editor" element={<RoleWorkspace requiredRole="editor" />} />
            <Route path="/workspaces/scorer" element={<Navigate to="/workspaces/scorer/live" replace />} />
            <Route path="/workspaces/scorer/live" element={<RoleWorkspace requiredRole="scorer" />} />
            <Route path="/workspaces/scorer/:matchId" element={<RoleWorkspace requiredRole="scorer" />} />
            <Route path="/workspaces/referee" element={<RoleWorkspace requiredRole="referee" />} />
            <Route path="/workspaces/referee/:matchId" element={<RoleWorkspace requiredRole="referee" />} />
            <Route path="/dictator/*" element={<RoleWorkspace requiredRole="dictator" />} />

            {/* The addresses from before the season was in the path lead to the same pages. */}
            {Object.entries(OLD_PAGES).map(([from, section]) => <Route key={from} path={from} element={<OldSectionRedirect section={section} />} />)}
            <Route path="/standings/:division" element={<OldSectionRedirect section="standings" />} />

            {/* A match and an article carry their own season, so their addresses name neither. */}
            <Route path="/matches/:id" element={<PublicRoute width="narrow"><RecordSectionGate kind="match"><MatchTimeline /></RecordSectionGate></PublicRoute>} />
            
            {/* Note the :id syntax! This catches /article/12345 */}
            <Route path="/article/:id" element={<PublicRoute width="narrow"><RecordSectionGate kind="article"><ArticleView /></RecordSectionGate></PublicRoute>} />

            <Route path="/wc" element={<ArchiveFrame><WorldCup /></ArchiveFrame>} />
            
            {/* Protected Routes (Require Login/Profile) */}
            <Route path="/profile" element={<ProtectedRoute><UserProfile /></ProtectedRoute>} />
            
            {/* Catch-all for bad URLs */}
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
          </TestMode>
        </BrowserRouter>
      </LeagueProvider>
    </AuthProvider>
    </MotionConfig>
  );
}

export default App;
