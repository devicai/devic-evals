import { Col, Row, Typography } from 'antd';
import type { Billing } from '../../api';
import { formatCost, formatNumber } from '../../lib/format';

export function UsageSummary({ billing }: { billing?: Billing }) {
  if (!billing) return null;
  return (
    <Row gutter={[16, 8]} style={{ marginBottom: 16 }}>
      {(['executor', 'supervisor', 'combined'] as const).map((role) => {
        const meter = billing[role];
        return (
          <Col key={role} xs={24} md={8}>
            <Typography.Text strong>
              {role[0].toUpperCase() + role.slice(1)} · {formatCost(meter.costUsd)}
            </Typography.Text>
            <div>
              <Typography.Text type="secondary">
                {formatNumber(meter.tokens)} tokens · {formatNumber(meter.cached)} cached
              </Typography.Text>
            </div>
          </Col>
        );
      })}
    </Row>
  );
}
