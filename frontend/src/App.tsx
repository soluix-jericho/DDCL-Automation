import { useCallback, useEffect, useState } from 'react';
import { ApiError, getDdcl, listSteps, Step } from './api';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { AccountsScreen } from './screens/AccountsScreen';
import { AuditScreen } from './screens/AuditScreen';
import { ChangePasswordDialog } from './screens/ChangePasswordDialog';
import { ComposeScreen } from './screens/ComposeScreen';
import { DashboardScreen, DashboardState, INITIAL_DASHBOARD } from './screens/DashboardScreen';
import { DdclEditorScreen } from './screens/DdclEditorScreen';
import { ExportScreen } from './screens/ExportScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { LoginScreen } from './screens/LoginScreen';

type Tab = 'dashboard' | 'library' | 'compose' | 'export' | 'accounts' | 'audit';

const TABS: Array<{ id: Tab; label: string; adminOnly?: boolean }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'library', label: 'Library' },
  { id: 'compose', label: 'Susun DDCL' },
  { id: 'export', label: 'Unduh Excel' },
  { id: 'accounts', label: 'Akun', adminOnly: true },
  { id: 'audit', label: 'Audit', adminOnly: true },
];

/** Route guard: loading, then Login while anonymous, otherwise the portal. */
function Shell() {
  const { status, user, can, logout } = useAuth();
  const [tab, setTab] = useState<Tab>('dashboard');
  const [steps, setSteps] = useState<Step[]>([]);
  // U5: what the Dashboard shows is kept here so it survives a visit to another menu, and is dropped at logout (BR5.12).
  const [dashboard, setDashboard] = useState<DashboardState>(INITIAL_DASHBOARD);
  const [dashboardNotice, setDashboardNotice] = useState<string | null>(null);
  const [dashboardReload, setDashboardReload] = useState(0);
  // The DDCL open in the editor (by id): set after Buat DDCL or Buat Versi Baru, or when another version is picked.
  const [ddclId, setDdclId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);

  // The compose screen picks from the full Library; reload it whenever the Library screen changes something.
  const loadSteps = useCallback(() => {
    listSteps()
      .then((list) => {
        setSteps(list);
        setLoadError(null);
      })
      .catch((err: Error) => setLoadError(err.message));
  }, []);

  useEffect(() => {
    if (status === 'authenticated') loadSteps();
  }, [status, loadSteps]);

  // A user who signed out must not see the previous user's DDCL when the next one signs in.
  useEffect(() => {
    if (status === 'anonymous') {
      setDdclId(null);
      setTab('dashboard');
      setDashboard(INITIAL_DASHBOARD);
      setDashboardNotice(null);
      setChangingPassword(false);
    }
  }, [status]);

  const selectTab = (id: Tab) => {
    setDashboardNotice(null);
    setTab(id);
  };
  // A row or a version picked on the Dashboard opens in the compose menu; the lock rules there are U3's (BR5.14).
  // A DDCL deleted since the list loaded (404) is answered here, on the Dashboard, with a message and a reload.
  const openFromDashboard = (id: string) => {
    const open = () => {
      setDdclId(id);
      selectTab('compose');
    };
    getDdcl(id).then(open, (err: unknown) => {
      if (err instanceof ApiError && err.status === 404) {
        setDashboardNotice('DDCL tidak ditemukan: kemungkinan sudah dihapus. Daftar dimuat ulang.');
        setDashboardReload((n) => n + 1);
      } else {
        open(); // any other failure: the editor shows its own error
      }
    });
  };

  if (status === 'loading') {
    return (
      <p data-testid="auth-loading" role="status">
        Memuat...
      </p>
    );
  }
  if (status === 'anonymous' || !user) return <LoginScreen />;

  const visibleTabs = TABS.filter((t) => !t.adminOnly || can('admin'));
  const activeTab = visibleTabs.some((t) => t.id === tab) ? tab : 'dashboard';

  return (
    <div className="flex h-screen">
      {/* BR5.13: all menus live in the left panel, which scrolls on its own (usable at 200% zoom). */}
      <nav
        aria-label="Menu utama"
        data-testid="side-nav"
        className="flex w-52 shrink-0 flex-col gap-1 overflow-y-auto border-r border-gray-300 p-3"
      >
        {visibleTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`tab-${t.id}`}
            aria-current={activeTab === t.id ? 'page' : undefined}
            className={`rounded border-l-4 px-3 py-2 text-left ${activeTab === t.id ? 'border-blue-700 bg-blue-50 font-bold' : 'border-transparent hover:bg-gray-100'}`}
            onClick={() => selectTab(t.id)}
          >
            {t.label}
            {activeTab === t.id && <span className="sr-only"> (menu aktif)</span>}
          </button>
        ))}
      </nav>
      <main className="min-w-0 flex-1 overflow-y-auto p-3">
        <h1>Portal DDCL Otomatis</h1>
        <div data-testid="user-menu" className="flex items-center gap-3 text-sm">
          <span data-testid="user-name">
            {user.name} ({user.role})
          </span>
          <button
            type="button"
            data-testid="change-password-open"
            className="underline"
            onClick={() => setChangingPassword(true)}
          >
            Ganti Kata Sandi
          </button>
          <button
            type="button"
            data-testid="logout"
            className="underline"
            onClick={() => void logout()}
          >
            Keluar
          </button>
        </div>
        {changingPassword && <ChangePasswordDialog onClose={() => setChangingPassword(false)} />}
        {loadError && (
          <p role="alert" data-testid="load-error">
            {loadError}
          </p>
        )}
        {activeTab === 'dashboard' && (
          <DashboardScreen
            state={dashboard}
            onStateChange={setDashboard}
            canCreate={can('editor')}
            onOpen={openFromDashboard}
            onCreate={() => selectTab('compose')}
            notice={dashboardNotice}
            reloadKey={dashboardReload}
          />
        )}
        {activeTab === 'library' && (
          <LibraryScreen
            onLibraryChanged={loadSteps}
            canWrite={can('editor')}
            canDelete={can('admin')}
          />
        )}
        {activeTab === 'compose' &&
          (ddclId ? (
            <DdclEditorScreen
              key={ddclId}
              ddclId={ddclId}
              steps={steps}
              canWrite={can('editor')}
              canDelete={can('admin')}
              onOpen={setDdclId}
              onClose={() => setDdclId(null)}
            />
          ) : (
            <ComposeScreen onDdclCreated={(d) => setDdclId(d.id)} canWrite={can('editor')} />
          ))}
        {activeTab === 'export' && <ExportScreen ddclId={ddclId} />}
        {activeTab === 'accounts' && can('admin') && <AccountsScreen />}
        {activeTab === 'audit' && can('admin') && <AuditScreen />}
      </main>
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
