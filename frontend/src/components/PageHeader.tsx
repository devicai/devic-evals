import type { ReactNode } from 'react';
import { Breadcrumb, Button, Space, Tooltip, Typography } from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faRotateRight } from '@fortawesome/free-solid-svg-icons';
import { Link } from '../navigation';
import type { Resource } from '../hooks/useResource';

/** Title, context and actions of a page. `resource` adds a refresh button. */
export function PageHeader({
  trail,
  title,
  tag,
  details,
  resource,
  extra,
}: {
  trail?: { label: string; to: string }[];
  title: string;
  tag?: ReactNode;
  details?: ReactNode;
  resource?: Resource<unknown>;
  extra?: ReactNode;
}) {
  return (
    <header style={{ marginBottom: 12 }}>
      {trail && (
        <Breadcrumb
          style={{ marginBottom: 8 }}
          items={[
            ...trail.map(({ label, to }) => ({
              title: <Link to={to}>{label}</Link>,
            })),
            { title },
          ]}
        />
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <Space size={12} wrap>
          <Typography.Title
            level={4}
            style={{ margin: 0, overflowWrap: 'anywhere' }}
          >
            {title}
          </Typography.Title>
          {tag}
        </Space>
        <Space size={8} align="start">
          {resource && (
            <Tooltip title="Refresh">
              <Button
                type="text"
                aria-label="Refresh"
                loading={resource.loading}
                icon={<FontAwesomeIcon icon={faRotateRight} />}
                onClick={resource.reload}
              />
            </Tooltip>
          )}
          {extra}
        </Space>
      </div>
      {details && <Typography.Text type="secondary">{details}</Typography.Text>}
    </header>
  );
}
