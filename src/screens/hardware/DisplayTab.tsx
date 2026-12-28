import React from 'react';
import { Text } from 'react-native';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import {
  aspectRatio,
  brightnessPercent,
  diagonalInches,
  dpSize,
  formatHz,
  formatTimeout,
  hdrTypeLabel,
  refreshRates,
  rotationLabel,
} from '../../core/display';
import { fromNullable, unavailable } from '../../core/readable';
import { useLoaded } from '../../hooks/useLoaded';
import { getDisplayInfo } from '../../native/displayInfo';
import { useTheme } from '../../theme/ThemeProvider';
import { spacing, typography } from '../../theme/tokens';

export function DisplayTab({ active }: { active: boolean }) {
  const t = useTheme();
  const { value: d, error } = useLoaded(getDisplayInfo, active, 3000);

  if (error && !d) {
    return (
      <InfoCard title="Could not read display information">
        <Text style={[typography.body, { color: t.danger }]}>{error}</Text>
      </InfoCard>
    );
  }
  if (!d) {
    return (
      <InfoCard title="Display">
        <Text style={[typography.body, { color: t.textMuted }]}>Reading display...</Text>
      </InfoCard>
    );
  }

  const inches = diagonalInches(d.widthPx, d.heightPx, d.xdpi, d.ydpi);
  const rates = refreshRates(d.modes);
  const activeMode = d.modes.find(m => m.id === d.activeModeId);
  const pct = brightnessPercent(d.brightness);

  return (
    <>
      <InfoCard title="Screen">
        <MetricRow label="Resolution" value={`${d.widthPx} × ${d.heightPx} px`} />
        <MetricRow label="Aspect ratio" value={aspectRatio(d.widthPx, d.heightPx)} />
        <MetricRow label="Size (diagonal, approx.)" value={fromNullable(inches != null ? `${inches} in` : null)} />
        <MetricRow label="Density" value={`${d.densityDpi} dpi (${Math.round(d.density * 100) / 100}×)`} />
        <MetricRow label="Layout size" value={`${dpSize(d.widthPx, d.density)} × ${dpSize(d.heightPx, d.density)} dp`} />
        <MetricRow label="Reported DPI (x / y)" value={`${Math.round(d.xdpi)} / ${Math.round(d.ydpi)}`} />
        <MetricRow label="Orientation" value={rotationLabel(d.rotation)} />
        <MetricRow label="Font scale" value={`${Math.round(d.fontScale * 100) / 100}×`} />
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          The diagonal is calculated from the DPI the phone reports, which manufacturers often set
          approximately, so treat it as an estimate. Panel type (LCD / OLED) is not exposed to apps.
        </Text>
      </InfoCard>

      <InfoCard title="Refresh rate">
        <MetricRow label="Current" value={formatHz(Math.round(d.refreshRate * 10) / 10)} />
        <MetricRow
          label="Active mode"
          value={fromNullable(activeMode ? `${activeMode.width} × ${activeMode.height} @ ${formatHz(Math.round(activeMode.refreshRate * 10) / 10)}` : null)}
        />
        <MetricRow label="Supported rates" value={fromNullable(rates.length ? rates.map(formatHz).join(', ') : null)} />
        {d.modes.length > 1 ? (
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            {d.modes.length} display modes reported by the system.
          </Text>
        ) : null}
      </InfoCard>

      <InfoCard title="Colour and HDR">
        <MetricRow label="Wide colour gamut" value={d.wideColorGamut ? 'Yes' : 'No'} />
        <MetricRow
          label="HDR formats"
          value={d.hdrTypes.length ? d.hdrTypes.map(hdrTypeLabel).join(', ') : 'None reported'}
        />
        <MetricRow
          label="HDR peak brightness"
          value={d.hdrTypes.length ? fromNullable(d.hdrMaxLuminance != null ? `${Math.round(d.hdrMaxLuminance)} nits` : null) : unavailable('notSupportedByHardware')}
        />
      </InfoCard>

      <InfoCard title="Brightness and timeout">
        <MetricRow label="Brightness setting" value={
            pct != null
              ? `${pct}%`
              : d.brightness != null && d.brightness >= 0
                ? `${d.brightness} (manufacturer scale)`
                : fromNullable<string>(null)
          }
        />
        <MetricRow label="Adaptive brightness" value={fromNullable(d.autoBrightness == null ? null : d.autoBrightness ? 'On' : 'Off')} />
        <MetricRow label="Screen timeout" value={fromNullable(formatTimeout(d.screenTimeoutMs))} />
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Brightness is the slider value the phone stores, not a measured luminance. Some manufacturers use a scale larger than 0 to 255 whose maximum apps cannot read, so no percentage is shown for those.
        </Text>
      </InfoCard>
    </>
  );
}
