import { useState } from 'react';
import { Button, Drawer, Grid, Result, Skeleton, theme } from 'antd';
import { MenuOutlined } from '@ant-design/icons';
import { Link, Outlet, useLocation } from 'react-router';
import { useSession } from '../../context/SessionContext';
import KeyForm from '../KeyForm';
import Sidebar from './Sidebar/Sidebar';

/** Pages load only after the session is known. Settings always opens. */
function Content() {
  const { session, error, loading, reload, version } = useSession();
  const { pathname } = useLocation();

  if (session || pathname.startsWith('/settings')) return <Outlet key={version} />;
  if (!error) return <Skeleton active style={{ padding: 10 }} />;
  return error.status === 401 || error.status === 403 ? (
    <div style={{ maxWidth: 460, margin: '10vh auto', padding: 12 }}>
      <KeyForm title={error.status === 401 ? 'Enter API key' : 'Use a different API key'} />
    </div>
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

function MobileMenu() {
  const [open, setOpen] = useState(false);
  return (
    <header className="mobile-header">
      <Button
        type="text"
        size="large"
        aria-label="Open navigation"
        aria-expanded={open}
        icon={<MenuOutlined />}
        onClick={() => setOpen(true)}
      />
      <Link to="/experiments">Devic Evals</Link>
      <Drawer
        title="Navigation"
        placement="left"
        width="min(320px, 90vw)"
        open={open}
        onClose={() => setOpen(false)}
        styles={{ body: { padding: 5 } }}
      >
        <Sidebar />
      </Drawer>
    </header>
  );
}

function AppLayout() {
  const { token } = theme.useToken();
  const { md } = Grid.useBreakpoint();
  const location = useLocation();
  const compact = md === false;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: compact ? 'column' : 'row',
        height: '100dvh',
        width: '100vw',
        overflow: 'hidden',
        padding: 5,
        gap: 5,
        backgroundColor: '#141414',
      }}
    >
      {compact ? (
        <MobileMenu key={location.key} />
      ) : (
        <div style={{ width: '15%', minWidth: 250, flexShrink: 0 }}>
          <Sidebar />
        </div>
      )}

      {/* Main content panel */}
      <main
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          backgroundColor: token.colorBgContainer,
          borderRadius: 8,
          padding: compact ? 0 : 10,
          overflowY: 'auto',
        }}
      >
        <Content />
      </main>
    </div>
  );
}

export default AppLayout;
