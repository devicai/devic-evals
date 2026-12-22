import { useLayoutEffect } from 'react';
import { App, Tabs } from 'antd';
import { Navigate, Routes, useLocation } from 'react-router';
import { attachTransport, type Transport } from './api';
import { HostedSession, type RunAction } from './context/SessionContext';
import { WorkspaceBase, useNavigate } from './navigation';
import { workspaceRoutes } from './workspaceRoutes';
import './workspace.css';

interface Props {
  base: string;
  runAction?: RunAction;
  request: Transport;
  internalEnabled: boolean;
  dark: boolean;
}
const sections = ['Experiments', 'Datasets', 'Projects'];

function Pages({ base }: { base: string }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const active = pathname.slice(base.length + 1).split('/')[0];
  if (!sections.some((section) => section.toLowerCase() === active))
    return <Navigate to={base + '/experiments'} replace />;
  return (
    <>
      <Tabs
        activeKey={active}
        onChange={(key) => navigate('/' + key)}
        items={sections.map((label) => ({ key: label.toLowerCase(), label }))}
      />
      <Routes>{workspaceRoutes}</Routes>
    </>
  );
}

/** Mount once beneath a parent Router and ConfigProvider. Remount on account changes. */
export default function Embedded({ base, request, internalEnabled, dark, runAction }: Props) {
  useLayoutEffect(() => attachTransport(request), [request]);
  return (
    <WorkspaceBase.Provider value={base}>
      <HostedSession internalEnabled={internalEnabled} runAction={runAction}>
        <App className="evals-workspace" data-theme={dark ? 'dark' : 'light'}>
          <Pages base={base} />
        </App>
      </HostedSession>
    </WorkspaceBase.Provider>
  );
}
