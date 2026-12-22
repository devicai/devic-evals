import { Descriptions, Typography, theme } from 'antd';

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Text as it is, anything else as indented JSON. Content is never rendered as HTML. */
export function JsonView({
  value,
  label,
  maxHeight = 320,
}: {
  value: unknown;
  /** Names the scrollable region for assistive technology. */
  label: string;
  maxHeight?: number;
}) {
  const { token } = theme.useToken();
  const isText = typeof value === 'string';
  const text = isText
    ? value
    : value === undefined
      ? 'Not available'
      : JSON.stringify(value, null, 2);
  return (
    <div
      style={{
        position: 'relative',
        backgroundColor: token.colorFillQuaternary,
        border: `1px solid ${token.colorBorderSecondary}`,
        borderRadius: token.borderRadius,
      }}
    >
      <pre
        tabIndex={0}
        role="region"
        aria-label={label}
        style={{
          margin: 0,
          padding: '8px 32px 8px 8px',
          color: token.colorText,
          maxHeight,
          overflow: 'auto',
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          fontFamily: isText ? 'inherit' : token.fontFamilyCode,
          fontSize: 12,
        }}
      >
        {text}
      </pre>
      {value !== undefined && (
        <Typography.Text
          copyable={{ text, tooltips: [`Copy ${label.toLowerCase()}`, 'Copied'] }}
          style={{ position: 'absolute', top: 6, right: 8 }}
        />
      )}
    </div>
  );
}

function Field({ name, value }: { name: string; value: unknown }) {
  if (value !== null && typeof value === 'object') {
    return <JsonView value={value} label={name} maxHeight={240} />;
  }
  return (
    <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
      {typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value)}
    </span>
  );
}

/** An object whose fields depend on the schema of each experiment. */
export function ObjectView({ value, label }: { value: unknown; label: string }) {
  if (!isObject(value) || !Object.keys(value).length) {
    return <JsonView value={value} label={label} />;
  }
  return (
    <Descriptions
      size="small"
      column={1}
      bordered
      styles={{ label: { width: 200 } }}
      items={Object.entries(value).map(([key, content]) => ({
        key,
        label: key,
        children: <Field name={key} value={content} />,
      }))}
    />
  );
}
