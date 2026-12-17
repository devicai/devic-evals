import { Button, Result, Skeleton, theme } from 'antd';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { useSession } from '../../context/SessionContext';
import Sidebar from './Sidebar/Sidebar';

/** Pages load only after the session is known. Settings always opens. */
function Content() {
  const { session, error, loading, reload, version } = useSession();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  if (session || pathname.startsWith('/settings')) return <Outlet key={version} />;
  if (!error) return <Skeleton active style={{ padding: 10 }} />;
  return error.status === 401 || error.status === 403 ? (
    <Result
      status="403"
      title={
        error.status === 401 ? 'An API key is needed' : 'This API key does not work here'
      }
      subTitle={error.message}
      extra={
        <Button type="primary" onClick={() => navigate('/settings')}>
          Enter API key
        </Button>
      }
    />
  ) : (
    <Result
      status="warning"
      title="Could not connect"
      subTitle={error.message}
      extra={
        <Button type="primary" onClick={reload} loading={loading}>
          Retry
        </Button>
      }
    />
  );
}

/**
 * Main layout — matches the Devic frontend structure exactly.
 *
 * Layout:
 *   - Horizontal flex, full viewport
 *   - Sidebar: 15% min 250px
 *   - Content panel: flex 1, scroll contained
 *   - Outer padding: 5px, gap: 5px
 */
function AppLayout() {
  const { token } = theme.useToken();

  return (
    <div
      style={{
        display: 'flex',
        height: '100vh',
        width: '100vw',
        overflow: 'hidden',
        padding: 5,
        gap: 5,
        backgroundColor: '#141414',
      }}
    >
      {/* Sidebar — width 15% min 250px */}
      <div style={{ width: '15%', minWidth: 250, flexShrink: 0 }}>
        <Sidebar />
      </div>

      {/* Main content panel */}
      <main
        style={{
          flex: 1,
          minWidth: 0,
          backgroundColor: token.colorBgContainer,
          borderRadius: 8,
          padding: 10,
          overflowY: 'auto',
        }}
      >
        <Content />
      </main>
    </div>
  );
}

export default AppLayout;
