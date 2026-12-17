import type { ReactNode } from 'react';
import { Breadcrumb, Button, Space, Tooltip, Typography } from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faRotateRight } from '@fortawesome/free-solid-svg-icons';
import { Link } from 'react-router';
import type { Resource } from '../../hooks/useResource';

export function PageHeader({
  trail,
  title,
  tag,
  details,
  resource,
}: {
  trail: { label: string; to: string }[];
  title: string;
  tag: ReactNode;
  details: ReactNode;
  resource: Resource<unknown>;
}) {
  return (
    <header style={{ marginBottom: 12 }}>
      <Breadcrumb
        items={[
          ...trail.map(({ label, to }) => ({
            title: <Link to={to}>{label}</Link>,
          })),
          { title },
        ]}
      />
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: 12,
          marginTop: 8,
        }}
      >
        <Space size={12} wrap>
          <Typography.Title
            level={4}
            style={{ margin: 0, overflowWrap: 'anywhere' }}
          >
            {title}
          </Typography.Title>
          {tag}
        </Space>
        <Tooltip title="Refresh">
          <Button
            type="text"
            aria-label="Refresh"
            loading={resource.loading}
            icon={<FontAwesomeIcon icon={faRotateRight} />}
            onClick={resource.reload}
          />
        </Tooltip>
      </div>
      <Typography.Text type="secondary">{details}</Typography.Text>
    </header>
  );
}
