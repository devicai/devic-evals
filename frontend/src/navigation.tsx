import { createContext, useContext } from 'react';
import { Link as RouterLink, useNavigate as useRouterNavigate, type LinkProps } from 'react-router';

export const WorkspaceBase = createContext('');

function scoped(base: string, path: string) {
  return path.startsWith('/') ? base + path : path;
}

export function Link({ to, ...props }: LinkProps) {
  const base = useContext(WorkspaceBase);
  return <RouterLink {...props} to={typeof to === 'string' ? scoped(base, to) : to} />;
}

export function useNavigate() {
  const base = useContext(WorkspaceBase);
  const navigate = useRouterNavigate();
  return (path: string) => navigate(scoped(base, path));
}
