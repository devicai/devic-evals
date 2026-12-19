import { theme } from 'antd';

/** A thin bar. The value has to be written next to it, so this one is decoration. */
export function Meter({
  value,
  part = 0,
  color,
}: {
  /** Percentage of the track. */
  value: number;
  /** Percentage of the track for a share inside the value, in a lighter step. */
  part?: number;
  color?: string;
}) {
  const { token } = theme.useToken();
  const fill = color ?? token.colorPrimary;
  return (
    <div
      aria-hidden
      style={{
        display: 'flex',
        height: 6,
        borderRadius: 3,
        overflow: 'hidden',
        backgroundColor: token.colorFillSecondary,
      }}
    >
      <div style={{ width: `${part}%`, backgroundColor: fill, opacity: 0.45 }} />
      <div
        style={{
          width: `${value - part}%`,
          marginLeft: part > 0 ? 1 : 0,
          backgroundColor: fill,
        }}
      />
    </div>
  );
}
