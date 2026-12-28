import React from 'react';
import { Text } from 'react-native';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import {
  capabilityLabels,
  equivalentFocalLength,
  facingLabel,
  formatList,
  formatSize,
  hardwareLevelLabel,
  hasAutofocus,
  hasOis,
  megapixels,
  sortCameras,
} from '../../core/camera';
import { fromNullable } from '../../core/readable';
import { useLoaded } from '../../hooks/useLoaded';
import { CameraDevice, getCameras } from '../../native/cameraInfo';
import { useTheme } from '../../theme/ThemeProvider';
import { typography } from '../../theme/tokens';

function CameraCard({ c }: { c: CameraDevice }) {
  const mp = megapixels(c.pixelArray);
  const focal = c.focalLengths[0];
  const eq = focal != null ? equivalentFocalLength(focal, c.sensorSizeMm) : null;
  const caps = capabilityLabels(c.capabilities);
  return (
    <InfoCard title={`${facingLabel(c.facing)} camera (ID ${c.id})`}>
      <MetricRow label="Sensor resolution" value={fromNullable(mp != null ? `${mp} MP (${formatSize(c.pixelArray)})` : null)} />
      <MetricRow label="Largest photo" value={fromNullable(c.maxJpeg ? `${megapixels(c.maxJpeg)} MP (${formatSize(c.maxJpeg)})` : null)} />
      <MetricRow label="Largest video size" value={fromNullable(formatSize(c.maxVideo))} />
      <MetricRow label="Sensor size" value={fromNullable(c.sensorSizeMm ? `${c.sensorSizeMm.width.toFixed(2)} × ${c.sensorSizeMm.height.toFixed(2)} mm` : null)} />
      <MetricRow label="Aperture" value={fromNullable(c.apertures.length ? c.apertures.map(a => `f/${Number(a.toFixed(1))}`).join(', ') : null)} />
      <MetricRow label="Focal length" value={fromNullable(formatList(c.focalLengths, ' mm', 2))} />
      <MetricRow label="35 mm equivalent" value={fromNullable(eq != null ? `≈ ${eq} mm` : null)} />
      <MetricRow label="Autofocus" value={hasAutofocus(c) ? 'Yes' : 'No (fixed focus)'} />
      <MetricRow label="Optical stabilisation" value={hasOis(c) ? 'Yes' : 'No'} />
      <MetricRow label="Flash" value={c.flash ? 'Yes' : 'No'} />
      <MetricRow label="Max digital zoom" value={fromNullable(c.maxDigitalZoom != null ? `${Math.round(c.maxDigitalZoom * 10) / 10}×` : null)} />
      <MetricRow label="Camera2 level" value={fromNullable(hardwareLevelLabel(c.hardwareLevel))} />
      <MetricRow label="Sensor orientation" value={c.sensorOrientation >= 0 ? `${c.sensorOrientation}°` : fromNullable<string>(null)} />
      <MetricRow label="Capabilities" value={caps.length ? caps.join(', ') : 'Basic only'} />
      {c.physicalIds.length ? (
        <MetricRow label="Physical cameras" value={c.physicalIds.join(', ')} />
      ) : null}
    </InfoCard>
  );
}

export function CameraTab({ active }: { active: boolean }) {
  const t = useTheme();
  const { value, error } = useLoaded(getCameras, active);

  if (error && !value) {
    return (
      <InfoCard title="Could not read camera information">
        <Text style={[typography.body, { color: t.danger }]}>{error}</Text>
      </InfoCard>
    );
  }
  if (!value) {
    return (
      <InfoCard title="Camera">
        <Text style={[typography.body, { color: t.textMuted }]}>Reading cameras...</Text>
      </InfoCard>
    );
  }
  if (value.length === 0) {
    return (
      <InfoCard title="Camera">
        <Text style={[typography.body, { color: t.textMuted }]}>
          Android reports no cameras on this device.
        </Text>
      </InfoCard>
    );
  }

  return (
    <>
      {sortCameras(value).map(c => (
        <CameraCard key={c.id} c={c} />
      ))}
      <Text style={[typography.label, { color: t.textMuted, textAlign: 'center' }]}>
        This tab reads the camera hardware description only. It never opens the camera, captures
        nothing, and needs no permission (the Camera measure tool in the Tools tab asks separately). Android may hide extra lenses (ultra-wide,
        macro) from apps, so this list can be shorter than the lenses on the phone.
      </Text>
    </>
  );
}
