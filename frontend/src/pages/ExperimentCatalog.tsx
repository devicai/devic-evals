import { useState } from 'react';
import { Card, Input, Space, Table, Tag, Typography } from 'antd';

import { queryCatalog, type CatalogSummary, type CatalogTool } from '../api';
import { useResource } from '../hooks/useResource';

import { ResourceState } from '../components/evaluation/ResourceState';

import { JsonView } from '../components/evaluation/JsonView';

function ToolDetails({ id, name, runId }: { id: string; name: string; runId?: string }) {
  const result = useResource(JSON.stringify([id, runId, name]), (signal) =>
    queryCatalog<{ tools: CatalogTool[] }>(id, { op: 'describe', runId, names: [name] }, signal),
  );
  return (
    <ResourceState resource={result}>
      {(data) => <JsonView value={data.tools[0]} label="Tool definition" />}
    </ResourceState>
  );
}

export function ExperimentCatalog({
  id,
  runId,
  target,
}: {
  id: string;
  runId?: string;
  target?: string;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const meta = useResource(JSON.stringify([id, runId]), (signal) =>
    queryCatalog<CatalogSummary>(id, { op: 'summary', runId }, signal),
  );
  const search = useResource(JSON.stringify([id, runId, query, page]), (signal) =>
    queryCatalog<{ tools: CatalogTool[]; total: number }>(
      id,
      { op: 'search', runId, query, page, limit: 10 },
      signal,
    ),
  );
  return (
    <>
      <ResourceState resource={meta}>
        {(c) => (
          <>
            <Space wrap>
              <Typography.Text strong>
                {runId ? 'Available in this run' : 'Experiment catalog'}
              </Typography.Text>
              <Typography.Text>
                {c.totalTools} tools · {c.initiallyLoaded?.length ?? 0} initially loaded
              </Typography.Text>
              <Tag color="blue">{c.provider}</Tag>
              {target && <Typography.Text type="secondary">{target}</Typography.Text>}
            </Space>
            <div>
              <Typography.Text type="secondary" ellipsis style={{ maxWidth: 360 }}>
                {c.name} · {c.version}
              </Typography.Text>
            </div>
            <div style={{ marginTop: 12 }}>
              <Space wrap>
                {c.groups?.map((g) => (
                  <Tag key={g}>{g}</Tag>
                ))}
              </Space>
            </div>
          </>
        )}
      </ResourceState>
      <Card style={{ marginTop: 14 }} title="Explore tools">
        <Input.Search
          allowClear
          placeholder="Search by name or intent"
          enterButton="Search"
          onSearch={(value) => {
            setQuery(value.trim());
            setPage(1);
          }}
        />
        <Typography.Paragraph type="secondary" style={{ margin: '8px 0 16px' }}>
          These searches do not change any run. Expand a tool to fetch its input schema.
        </Typography.Paragraph>
        <ResourceState resource={search}>
          {(data) => (
            <Table<CatalogTool>
              rowKey="name"
              scroll={{ x: 540 }}
              dataSource={data.tools}
              size="small"
              pagination={{
                total: data.total,
                pageSize: 10,
                current: page,
                showSizeChanger: false,
                onChange: setPage,
              }}
              expandable={{
                expandedRowRender: (t) => <ToolDetails id={id} runId={runId} name={t.name} />,
              }}
              columns={[
                {
                  title: 'Tool',
                  render: (_, t) => <Typography.Text code>{t.name}</Typography.Text>,
                },
                { title: 'Group', dataIndex: 'group' },
                { title: 'Description', dataIndex: 'description' },
                {
                  title: 'Initial state',
                  render: (_, t) =>
                    meta.data?.initiallyLoaded.includes(t.name) ? (
                      <Tag color="green">Loaded</Tag>
                    ) : (
                      <Tag>Discoverable</Tag>
                    ),
                },
              ]}
            />
          )}
        </ResourceState>
      </Card>
    </>
  );
}
