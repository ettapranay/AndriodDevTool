import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, PermissionsAndroid, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Button } from '../../components/Button';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import { Segmented } from '../../components/Segmented';
import {
  FLOOR_MAX_DEG,
  FLOOR_MIN_DEG,
  floorDistance,
  focalLengthPx,
  fieldOfViewDeg,
  formatInches,
  formatLength,
  pitchBelowHorizon,
  realLength,
} from '../../core/tools';
import { useBackCamera } from '../../hooks/useBackCamera';
import { useTestSensor } from '../../hooks/useTestSensor';
import AndriodCameraPreview from '../../native/AndriodCameraPreviewNativeComponent';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, spacing, typography } from '../../theme/tokens';
import { ToolFrame, ToolProps } from './ToolFrame';

const TYPE_ACCEL = 1;
const HANDLE = 44;

type Pt = { x: number; y: number };
type DistMode = 'known' | 'floor';
type Perm = 'unknown' | 'granted' | 'denied';

/** A draggable round marker. Position is in preview pixels, kept inside [0,w]x[0,h]. */
function Marker({ pos, w, h, color, label, onMove }: { pos: Pt; w: number; h: number; color: string; label: string; onMove: (p: Pt) => void }) {
  const start = useRef<Pt>(pos);
  const latest = useRef({ w, h, onMove });
  latest.current = { w, h, onMove };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          start.current = posRef.current;
        },
        onPanResponderMove: (_e, g) => {
          const { w: W, h: H, onMove: cb } = latest.current;
          cb({
            x: Math.max(0, Math.min(W, start.current.x + g.dx)),
            y: Math.max(0, Math.min(H, start.current.y + g.dy)),
          });
        },
      }),
    [],
  );
  const posRef = useRef(pos);
  posRef.current = pos;
  return (
    <View
      {...pan.panHandlers}
      accessibilityLabel={`Marker ${label}`}
      style={{ position: 'absolute', left: pos.x - HANDLE / 2, top: pos.y - HANDLE / 2, width: HANDLE, height: HANDLE, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 3, borderColor: color, backgroundColor: 'rgba(255,255,255,0.35)' }} />
      <Text style={{ position: 'absolute', top: -6, color, fontWeight: '800', fontSize: 14, textShadowColor: '#000', textShadowRadius: 3 }}>{label}</Text>
    </View>
  );
}

export function CameraMeasureTool({ onClose }: ToolProps) {
  const t = useTheme();
  const { width: winW, height: winH } = useWindowDimensions();
  const cam = useBackCamera();
  const [perm, setPerm] = useState<Perm>('unknown');
  const [previewState, setPreviewState] = useState<{ status: string; message: string } | null>(null);
  const [distMode, setDistMode] = useState<DistMode>('known');
  const [distText, setDistText] = useState('');
  const [heightText, setHeightText] = useState('');
  const [floorCm, setFloorCm] = useState<number | null>(null);

  const portrait = winH >= winW;
  const W = Math.min(winW - spacing.lg * 2, 460);
  const H = Math.round((W * 4) / 3);
  const [a, setA] = useState<Pt>({ x: W * 0.3, y: H * 0.5 });
  const [b, setB] = useState<Pt>({ x: W * 0.7, y: H * 0.5 });

  // The preview is only on while this screen is open and the permission is granted.
  useEffect(() => {
    PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA)
      .then(ok => setPerm(ok ? 'granted' : 'unknown'))
      .catch(() => setPerm('unknown'));
  }, []);
  const ask = useCallback(() => {
    PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA)
      .then(r => setPerm(r === PermissionsAndroid.RESULTS.GRANTED ? 'granted' : 'denied'))
      .catch(() => setPerm('denied'));
  }, []);

  const { stream } = useTestSensor(TYPE_ACCEL, perm === 'granted' && portrait, 80);
  const pitch = stream.latest ? pitchBelowHorizon(stream.latest.values) : null;

  const f = cam?.focalLengths?.[0] ?? null;
  const sensor = cam?.sensorSizeMm ?? null;
  const shortSide = sensor ? Math.min(sensor.width, sensor.height) : null;
  const longSide = sensor ? Math.max(sensor.width, sensor.height) : null;
  const sensorRatio = longSide && shortSide ? longSide / shortSide : null;
  const ratioOk = sensorRatio != null && Math.abs(sensorRatio - 4 / 3) < 0.03;
  const fpx = f != null && shortSide != null ? focalLengthPx(f, shortSide, W) : null;
  const hfov = f != null && shortSide != null ? fieldOfViewDeg(f, shortSide) : null;
  const vfov = f != null && longSide != null ? fieldOfViewDeg(f, longSide) : null;

  const typedCm = Number.parseFloat(distText.replace(',', '.'));
  const heightCm = Number.parseFloat(heightText.replace(',', '.'));
  const distanceCm = distMode === 'known' ? (typedCm > 0 ? typedCm : null) : floorCm;
  const pixels = Math.hypot(b.x - a.x, b.y - a.y);
  const lengthCm = fpx != null && distanceCm != null ? realLength(pixels, distanceCm, fpx) : null;

  const livePitchOk = pitch != null && pitch >= FLOOR_MIN_DEG && pitch <= FLOOR_MAX_DEG;
  const takeFloor = () => {
    if (pitch == null || !(heightCm > 0)) return;
    setFloorCm(floorDistance(heightCm, pitch));
  };

  let body: React.ReactNode;
  if (cam === undefined) {
    body = <Text style={[typography.body, { color: t.textMuted }]}>Reading the camera's specifications...</Text>;
  } else if (cam === null || f == null || shortSide == null) {
    body = (
      <InfoCard>
        <Text style={[typography.body, { color: t.text }]}>
          Android does not report this phone's back-camera focal length and sensor size to apps, and both are needed to turn pixels into real
          lengths. The tool will not guess them, so it is switched off on this phone.
        </Text>
      </InfoCard>
    );
  } else if (!portrait) {
    body = (
      <InfoCard>
        <Text style={[typography.body, { color: t.text }]}>Turn the phone upright (portrait) to measure. The camera view is built for portrait.</Text>
      </InfoCard>
    );
  } else if (perm !== 'granted') {
    body = (
      <InfoCard title="Camera permission">
        <Text style={[typography.body, { color: t.textMuted }]}>
          This tool shows the live camera picture so you can line up the markers. It never takes a photo, records video, or saves or sends any
          image. The camera is on only while this screen is open.
          {perm === 'denied' ? ' Permission was denied, so the camera cannot be shown. You can allow it in Android Settings, Apps, AndriodCheck, Permissions.' : ''}
        </Text>
        {perm !== 'denied' ? (
          <View style={{ marginTop: spacing.md }}>
            <Button label="Allow camera" onPress={ask} />
          </View>
        ) : null}
      </InfoCard>
    );
  } else {
    body = (
      <>
        <View style={{ width: W, height: H, alignSelf: 'center', borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#000' }}>
          <AndriodCameraPreview
            active
            style={{ width: W, height: H }}
            onStatus={e => setPreviewState(e.nativeEvent)}
          />
          {/* Centre crosshair: used by the floor method and for aiming. */}
          <View pointerEvents="none" style={{ position: 'absolute', left: W / 2 - 14, top: H / 2, width: 28, height: 1, backgroundColor: '#FFD54F' }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: W / 2, top: H / 2 - 14, width: 1, height: 28, backgroundColor: '#FFD54F' }} />
          {/* Line between the markers. */}
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: (a.x + b.x) / 2 - pixels / 2,
              top: (a.y + b.y) / 2 - 1.5,
              width: pixels,
              height: 3,
              backgroundColor: '#FFEB3B',
              transform: [{ rotate: `${Math.atan2(b.y - a.y, b.x - a.x)}rad` }],
            }}
          />
          <Marker pos={a} w={W} h={H} color="#FFEB3B" label="A" onMove={setA} />
          <Marker pos={b} w={W} h={H} color="#FF8A65" label="B" onMove={setB} />
        </View>
        {previewState?.status === 'failed' ? (
          <Text style={[typography.body, { color: t.danger }]}>The camera preview could not start: {previewState.message}</Text>
        ) : null}
        {previewState?.status === 'permissionRequired' ? (
          <Text style={[typography.body, { color: t.danger }]}>Android no longer allows the camera. Grant it again in Settings.</Text>
        ) : null}
      </>
    );
  }

  const ready = cam != null && f != null && shortSide != null && portrait && perm === 'granted';

  return (
    <ToolFrame
      title="Camera measure"
      subtitle="Estimate the size of things with the camera"
      howTo="1) Give the distance from the phone to the object. 2) Hold the phone upright and drag marker A and marker B to the two ends of what you want to measure. The length appears below. The object should face the camera squarely and be about the same distance from it all along."
      onClose={onClose}>
      {body}
      {ready ? (
        <>
          <InfoCard title="Step 1: distance to the object">
            <Segmented
              options={[
                { key: 'known' as DistMode, label: 'I know it' },
                { key: 'floor' as DistMode, label: 'From the floor' },
              ]}
              selected={distMode}
              onSelect={m => setDistMode(m)}
            />
            {distMode === 'known' ? (
              <View style={{ marginTop: spacing.md, gap: spacing.xs }}>
                <Text style={[typography.label, { color: t.textMuted }]}>Distance from the phone to the object (cm)</Text>
                <TextInput
                  value={distText}
                  onChangeText={setDistText}
                  keyboardType="decimal-pad"
                  placeholder="for example 100"
                  placeholderTextColor={t.textMuted}
                  accessibilityLabel="Distance to the object in centimetres"
                  style={{ borderWidth: 1, borderColor: t.border, borderRadius: radius.md, padding: spacing.md, color: t.text, fontSize: 18 }}
                />
              </View>
            ) : (
              <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
                <Text style={[typography.body, { color: t.textMuted }]}>
                  For an object standing on a flat floor. Enter how high the phone's camera is above the floor, aim the yellow crosshair at the spot
                  where the object touches the floor, hold still, and tap the button.
                </Text>
                <Text style={[typography.label, { color: t.textMuted }]}>Camera height above the floor (cm)</Text>
                <TextInput
                  value={heightText}
                  onChangeText={s => {
                    setHeightText(s);
                    setFloorCm(null);
                  }}
                  keyboardType="decimal-pad"
                  placeholder="for example 140"
                  placeholderTextColor={t.textMuted}
                  accessibilityLabel="Camera height above the floor in centimetres"
                  style={{ borderWidth: 1, borderColor: t.border, borderRadius: radius.md, padding: spacing.md, color: t.text, fontSize: 18 }}
                />
                <MetricRow label="Camera aimed" value={pitch != null ? `${pitch.toFixed(1)}° below level` : '...'} />
                <MetricRow label="Usable angle" value={`${FLOOR_MIN_DEG}° to ${FLOOR_MAX_DEG}° below level`} />
                <Button label="Measure distance to that spot" disabled={!livePitchOk || !(heightCm > 0)} onPress={takeFloor} />
                {pitch != null && !livePitchOk ? (
                  <Text style={[typography.label, { color: t.warning }]}>
                    Tilt the top of the phone toward the floor until the angle is between {FLOOR_MIN_DEG}° and {FLOOR_MAX_DEG}°.
                  </Text>
                ) : null}
              </View>
            )}
            <MetricRow label="Distance used" value={distanceCm != null ? `${formatLength(distanceCm)} (${formatInches(distanceCm)})` : 'Not set yet'} />
          </InfoCard>

          <InfoCard title="Step 2: result">
            <Text style={[typography.display, { color: lengthCm != null ? t.primary : t.textMuted }]}>
              {lengthCm != null ? formatLength(lengthCm) : 'Set the distance'}
            </Text>
            {lengthCm != null ? <MetricRow label="In inches / feet" value={formatInches(lengthCm)} /> : null}
            <MetricRow label="Between markers" value={`${Math.round(pixels)} px on the preview`} />
            <MetricRow label="Lens focal length" value={`${f.toFixed(2)} mm`} />
            <MetricRow label="Sensor (short side)" value={`${shortSide.toFixed(2)} mm`} />
            <MetricRow label="Field of view" value={hfov != null && vfov != null ? `${hfov.toFixed(0)}° × ${vfov.toFixed(0)}°` : '...'} />
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
              This is an estimate, usually within about 5 to 10 percent when the distance is right. It uses the camera's reported focal length and sensor
              size. The error grows if the object is tilted away from the camera, the distance is wrong, or the lens bends the edges of the picture. Do not
              use it where an exact size matters.
            </Text>
            {!ratioOk ? (
              <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>
                This camera's sensor is not 4:3, so the preview may crop it and the result is less accurate than usual.
              </Text>
            ) : null}
          </InfoCard>
        </>
      ) : null}
    </ToolFrame>
  );
}
