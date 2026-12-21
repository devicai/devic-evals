import { useState } from 'react';
import { Empty, Select, Space, Table, Typography } from 'antd';
import type { ResultVersion } from '../../api';
import { changes, versionsOf, type Change } from '../../lib/evaluation';
import { formatDate } from '../../lib/format';
import { JsonView, ObjectView } from './JsonView';

const { Text, Title } = Typography;

const shown = (value: unknown) =>
  value === undefined
    ? 'Not present'
    : typeof value === 'string'
      ? value
      : JSON.stringify(value);

/** Every version of a result. The newest one is selected until the user picks another. */
export function ResultVersions({
  results,
  scope,
  empty,
}: {
  results: ResultVersion[];
  scope: string;
  empty: string;
}) {
  const [picked, setPicked] = useState<number>();
  const versions = versionsOf(results, scope);
  if (!versions.length) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={empty} />;
  }

  const current =
    versions.find((item) => item.version === picked) ?? versions[0];
  const previous = versions.find((item) => item.version < current.version);
  const diff = previous ? changes(previous.value, current.value) : [];

  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <Space wrap size={12}>
        <Select
          size="small"
          aria-label="Result version"
          style={{ minWidth: 150 }}
          value={current.version}
          onChange={setPicked}
          options={versions.map((item, index) => ({
            value: item.version,
            label: `Version ${item.version}${index === 0 ? ' (current)' : ''}`,
          }))}
        />
        <Text type="secondary">
          {current.author}, {formatDate(current.createdAt)}
        </Text>
      </Space>
      {previous && (
        <div style={{ overflowWrap: 'anywhere' }}>
          <Text strong>Reason for this version: </Text>
          {current.reason}
        </div>
      )}
      <ObjectView value={current.value} label="Result" />
      {previous && (
        <div>
          <Title level={5}>Changes from version {previous.version}</Title>
          {diff.length ? (
            <Table<Change>
              size="small"
              rowKey="path"
              pagination={false}
              dataSource={diff}
              columns={[
                { title: 'Field', dataIndex: 'path', width: 200 },
                {
                  title: 'Before',
                  render: (_, row) => (
                    <JsonView value={shown(row.before)} label="Value before" />
                  ),
                },
                {
                  title: 'After',
                  render: (_, row) => (
                    <JsonView value={shown(row.after)} label="Value after" />
                  ),
                },
              ]}
            />
          ) : (
            <Text type="secondary">The values did not change.</Text>
          )}
        </div>
      )}
    </Space>
  );
}
