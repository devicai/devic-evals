import { useState } from 'react';
import { Menu, MenuProps } from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useLocation, useNavigate } from 'react-router';
import { listExperiments } from '../../../api';
import { useResource } from '../../../hooks/useResource';
import { MODULE_CONFIG } from './moduleConfig';

const RECENT_LIMIT = 20;
const MAX_ITEMS = 5;

type MenuItem = Required<MenuProps>['items'][number];

interface Props {
  searchText?: string;
  defaultExpanded?: boolean;
}

/**
 * Module menu — renders the module as a SINGLE top-level section with its
 * subsections as children. This matches the pattern of Devic's sidebar menus
 * (SidebarKnowledgeMenu, SidebarAgentsMenu, etc).
 *
 * Style notes:
 *   - Root item icon: 16px, strong text color, fontWeight 500
 *   - Child item icon: 13px, subtle text color
 *   - inlineIndent: 15
 *   - No border, transparent background
 */
export function SidebarModuleMenu({ searchText, defaultExpanded = true }: Props) {
  const navigate = useNavigate();
  const location = useLocation();

  const textColor = '#B3B3B3';
  const subtleColor = '#8c8c8c';
  const normalizedSearch = (searchText || '').toLowerCase().trim();

  // Recent experiments hang from the module section. The list page has them all.
  const { data, error } = useResource(
    `recent:${location.pathname}`,
    (signal) => listExperiments(RECENT_LIMIT, 0, signal),
  );
  const [recent, setRecent] = useState(data);
  if (data && data !== recent) setRecent(data);

  const matches = (recent?.data ?? []).filter((item) =>
    item.name.toLowerCase().includes(normalizedSearch),
  );
  const note = (key: string, label: string): MenuItem => ({
    key,
    label: (
      <span style={{ fontStyle: 'italic', fontSize: 12, color: subtleColor }}>
        {label}
      </span>
    ),
    onClick: () => navigate(MODULE_CONFIG.basePath),
  });
  const hidden =
    (normalizedSearch ? matches.length : (recent?.pagination.total ?? 0)) -
    Math.min(matches.length, MAX_ITEMS);

  const childItems: MenuItem[] = [
    ...MODULE_CONFIG.sections.map((section) => ({
      key: section.path,
      icon: (
        <FontAwesomeIcon
          icon={section.icon}
          style={{ fontSize: 13, color: subtleColor }}
        />
      ),
      label: section.label,
      onClick: () => navigate(section.path),
    })),
    ...matches.slice(0, MAX_ITEMS).map((item) => {
      const path = `/experiments/${encodeURIComponent(item.id)}`;
      return {
        key: path,
        label: item.name,
        title: item.name,
        onClick: () => navigate(path),
      };
    }),
    ...(!recent && !error ? [note('loading', 'Loading experiments...')] : []),
    ...(recent && normalizedSearch && !matches.length
      ? [note('empty', 'No recent experiment matches')]
      : []),
    ...(hidden > 0 ? [note('more', `${hidden} more`)] : []),
  ];

  const rootKey = MODULE_CONFIG.name.toLowerCase();

  const items: MenuItem[] = [
    {
      key: rootKey,
      icon: (
        <FontAwesomeIcon
          icon={MODULE_CONFIG.icon}
          style={{ fontSize: 16, color: textColor }}
        />
      ),
      label: (
        <span
          style={{ color: textColor, fontWeight: 500 }}
          onClick={(e) => {
            e.stopPropagation();
            navigate(MODULE_CONFIG.basePath);
          }}
        >
          {MODULE_CONFIG.name}
        </span>
      ),
      children: childItems,
    },
  ];

  // A run page selects its experiment. An older experiment selects the section.
  const experimentPath = location.pathname.split('/').slice(0, 3).join('/');
  const selectedKeys = !experimentPath.startsWith('/experiments')
    ? []
    : matches.slice(0, MAX_ITEMS).some(
          (item) => `/experiments/${encodeURIComponent(item.id)}` === experimentPath,
        )
      ? [experimentPath]
      : ['/experiments'];

  return (
    <Menu
      items={items}
      style={{
        width: '100%',
        border: 'none',
        backgroundColor: 'transparent',
      }}
      selectedKeys={selectedKeys}
      inlineIndent={15}
      mode="inline"
      defaultOpenKeys={defaultExpanded ? [rootKey] : undefined}
    />
  );
}
