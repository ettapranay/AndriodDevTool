import {
  accessoryFeatureReading,
  attachmentReading,
  chargingSourceReading,
  classifyDevice,
  cleanDevices,
  deviceTitle,
  endpointTotal,
  hex2,
  hex4,
  hostApiReading,
  hostFeatureReading,
  interfaceCategory,
  notReported,
  OTG_UNCONFIRMED,
  otgAssessment,
  UsbCheck,
  usbChecks,
} from '../src/core/usb';
import { headset, itf, keyboard, mouse, usbDevice, usbNoHost, usbStatus } from '../testUtils/usbFixtures';

const by = (cs: UsbCheck[], id: string) => cs.find(c => c.id === id)!;

describe('support readings', () => {
  it('host supported and unsupported are distinct and honest', () => {
    expect(hostFeatureReading(usbStatus()).kind).toBe('supported');
    expect(hostFeatureReading(usbNoHost()).kind).toBe('unsupported');
    expect(hostFeatureReading(null).kind).toBe('unavailable');
  });
  it('accessory support is reported separately', () => {
    expect(accessoryFeatureReading(usbStatus()).kind).toBe('supported');
    expect(accessoryFeatureReading(usbStatus({ featureAccessory: false })).kind).toBe('unsupported');
    expect(accessoryFeatureReading(usbStatus({ featureAccessory: false })).text).toMatch(/not a fault/);
  });
  it('host API availability', () => {
    expect(hostApiReading(usbStatus()).kind).toBe('available');
    expect(hostApiReading(usbNoHost()).kind).toBe('unavailable');
  });
  it('support is not connection: host support with nothing attached is "No device detected"', () => {
    const r = attachmentReading(usbStatus(), []);
    expect(r.kind).toBe('noDevice');
    expect(r.text).toMatch(/says nothing about the port/);
  });
  it('reports connected devices with a count', () => {
    expect(attachmentReading(usbStatus({ deviceCount: 2 }), [usbDevice(), keyboard()]).text).toMatch(/2 USB peripherals are attached/);
    expect(attachmentReading(usbStatus(), [usbDevice()]).text).toMatch(/1 USB peripheral is attached/);
  });
  it('does not call an unsupported phone "disconnected"', () => {
    const r = attachmentReading(usbNoHost(), null);
    expect(r.kind).toBe('unsupported');
    expect(r.text).toMatch(/Not applicable/);
  });
  it('unreadable list is unavailable', () => {
    expect(attachmentReading(usbStatus({ deviceCount: null }), null).kind).toBe('unavailable');
  });
});

describe('OTG assessment', () => {
  it('never concludes from the host feature alone', () => {
    const a = otgAssessment(usbStatus(), []);
    expect(a.kind).toBe('notReported');
    expect(a.text).toBe(OTG_UNCONFIRMED);
    expect(a.detail).toMatch(/necessary for OTG but not enough/);
  });
  it('does not call a missing host feature proof of "unsupported"', () => {
    const a = otgAssessment(usbNoHost(), []);
    expect(a.kind).toBe('notReported');
    expect(a.text).toBe(OTG_UNCONFIRMED);
    expect(a.detail).toMatch(/not proof/);
  });
  it('is confirmed only by an attached peripheral', () => {
    const a = otgAssessment(usbStatus({ deviceCount: 1 }), [usbDevice()]);
    expect(a.kind).toBe('available');
    expect(a.detail).toMatch(/does not show the peripheral works/);
  });
  it('is unavailable when Android did not answer', () => {
    expect(otgAssessment(null, null).kind).toBe('unavailable');
  });
  it('a device list without host support cannot confirm OTG', () => {
    expect(otgAssessment(usbNoHost(), [usbDevice()]).kind).toBe('notReported');
  });
});

describe('power and data', () => {
  it('never invents speed, voltage or power', () => {
    expect(notReported()).toEqual({ kind: 'notReported', text: 'Not reported by Android' });
  });
  it('shows the charging source only when Android reports one', () => {
    expect(chargingSourceReading(usbStatus({ plugged: 'usb' })).text).toBe('USB');
    expect(chargingSourceReading(usbStatus({ plugged: 'none' })).text).toBe('Nothing plugged in');
    expect(chargingSourceReading(usbStatus({ plugged: 'unknown' })).kind).toBe('notReported');
    expect(chargingSourceReading(null).kind).toBe('unavailable');
  });
});

describe('hex and categories', () => {
  it('formats ids consistently', () => {
    expect(hex4(0x46d)).toBe('0x046D');
    expect(hex4(0xffff)).toBe('0xFFFF');
    expect(hex2(9)).toBe('0x09');
  });
  it('classifies interfaces from class codes only', () => {
    expect(interfaceCategory(itf(8))).toBe('storage');
    expect(interfaceCategory(itf(3, 1, 1))).toBe('keyboard');
    expect(interfaceCategory(itf(3, 1, 2))).toBe('mouse');
    expect(interfaceCategory(itf(3, 0, 0))).toBe('hid');
    expect(interfaceCategory(itf(1))).toBe('audio');
    expect(interfaceCategory(itf(0x0e))).toBe('camera');
    expect(interfaceCategory(itf(9))).toBe('hub');
    expect(interfaceCategory(itf(2, 2))).toBe('serial');
    expect(interfaceCategory(itf(2, 6))).toBe('network');
    expect(interfaceCategory(itf(2, 0x0d))).toBe('network');
    expect(interfaceCategory(itf(0xff))).toBe('other');
    expect(interfaceCategory(itf(7))).toBe('other');
  });
  it('never uses the device name', () => {
    const d = usbDevice({ product: 'Super Keyboard Pro', interfaces: [itf(0xff)] });
    expect(classifyDevice(d).categories).toEqual(['other']);
  });
  it('a plain device has one category and is not composite', () => {
    expect(classifyDevice(usbDevice())).toEqual({ categories: ['storage'], composite: false });
    expect(deviceTitle(keyboard())).toBe('Keyboard');
    expect(deviceTitle(mouse())).toBe('Mouse');
  });
  it('a composite device lists every category instead of forcing one', () => {
    const c = classifyDevice(headset());
    expect(c.categories).toEqual(['audio', 'hid']);
    expect(c.composite).toBe(true);
    expect(deviceTitle(headset())).toBe('Composite USB device');
  });
  it('a hub is recognised by device class', () => {
    expect(classifyDevice(usbDevice({ deviceClass: 9, interfaces: [itf(9)] })).categories).toEqual(['hub']);
  });
  it('a CDC serial pair is serial, not "serial + other"', () => {
    expect(classifyDevice(usbDevice({ interfaceCount: 2, interfaces: [itf(2, 2), itf(0x0a)] })).categories).toEqual(['serial']);
  });
  it('a device with no readable interface is unknown (or other with a device class)', () => {
    expect(classifyDevice(usbDevice({ interfaceCount: 0, interfaces: [] })).categories).toEqual(['unknown']);
    expect(classifyDevice(usbDevice({ interfaceCount: 0, interfaces: [], deviceClass: 0xff })).categories).toEqual(['other']);
  });
  it('sums endpoints only when interfaces are known', () => {
    expect(endpointTotal(headset())).toBe(2);
    expect(endpointTotal(usbDevice({ interfaces: [] }))).toBeNull();
  });
});

describe('cleaning the device list', () => {
  it('keeps one record per key (no duplicates), sorted, and drops junk', () => {
    const raw = [usbDevice({ key: 5 }), usbDevice({ key: 5, product: 'dup' }), { key: 'x' }, null, 'junk', usbDevice({ key: 2, vendorId: 70000 }), usbDevice({ key: 3 })];
    const out = cleanDevices(raw);
    expect(out.map(d => d.key)).toEqual([3, 5]);
    expect(out[1].product).toBe('Test Drive');
  });
  it('cleans fields and never carries an unknown one (such as a serial number)', () => {
    const [d] = cleanDevices([{ ...usbDevice(), serial: 'SN99', serialNumber: 'SN99', deviceName: '/dev/bus/usb/001/002', interfaces: [{ cls: 8, subclass: 6, protocol: 80, endpoints: 2 }, { cls: 999 }, 5], manufacturer: '  ', product: 'x'.repeat(200), hasPermission: 'yes' }]);
    expect(JSON.stringify(d)).not.toMatch(/SN99|serial|dev\/bus/i);
    expect(d.interfaces).toHaveLength(1);
    expect(d.manufacturer).toBeNull();
    expect(d.product).toHaveLength(64);
    expect(d.hasPermission).toBeNull();
  });
  it('handles non-arrays', () => {
    expect(cleanDevices(null)).toEqual([]);
    expect(cleanDevices('x')).toEqual([]);
  });
});

describe('diagnostic checks', () => {
  const ok = (o = {}) => ({ status: usbStatus(), devices: [], ran: true, ...o });
  it('are all "not tested" until run, unavailable without a status', () => {
    expect(usbChecks(ok({ ran: false })).every(c => c.result === 'notTested')).toBe(true);
    expect(usbChecks(ok({ ran: false })).length).toBe(8);
    expect(usbChecks(ok({ status: null })).every(c => c.result === 'unavailable')).toBe(true);
  });
  it('host supported, nothing attached: no failure, attachment unavailable, device checks not tested', () => {
    const cs = usbChecks(ok());
    expect(by(cs, 'hostHw').result).toBe('passed');
    expect(by(cs, 'hostApi').result).toBe('passed');
    expect(by(cs, 'attachment').result).toBe('unavailable');
    expect(by(cs, 'attachment').detail).toMatch(/does not mean the port is faulty/);
    expect(['discovery', 'permission', 'interfaces'].map(id => by(cs, id).result)).toEqual(['notTested', 'notTested', 'notTested']);
    expect(by(cs, 'otg').result).toBe('unavailable');
    expect(by(cs, 'otg').detail).toContain(OTG_UNCONFIRMED);
    expect(cs.some(c => c.result === 'failed')).toBe(false);
  });
  it('unsupported host fails only the hardware check; connection checks are unavailable, never failed', () => {
    const cs = usbChecks(ok({ status: usbNoHost(), devices: null }));
    expect(cs.filter(c => c.result === 'failed').map(c => c.id)).toEqual(['hostHw']);
    expect(by(cs, 'hostHw').detail).toMatch(/not a measured fault and not a failed connection/);
    expect(by(cs, 'attachment').detail).toMatch(/unsupported hardware, not a failed connection/);
    expect(by(cs, 'hostApi').result).toBe('unavailable');
    expect(by(cs, 'accessoryHw').result).toBe('unavailable');
  });
  it('host declared but no manager fails the API check', () => {
    expect(by(usbChecks(ok({ status: usbStatus({ managerAvailable: false }) })), 'hostApi').result).toBe('failed');
  });
  it('an attached device passes attachment, discovery and interfaces, and confirms OTG with a caveat', () => {
    const cs = usbChecks(ok({ status: usbStatus({ deviceCount: 1 }), devices: [usbDevice({ hasPermission: true })] }));
    expect(['attachment', 'discovery', 'permission', 'interfaces', 'otg'].map(id => by(cs, id).result)).toEqual(['passed', 'passed', 'passed', 'passed', 'passed']);
    expect(by(cs, 'attachment').detail).toMatch(/does not show it works/);
    expect(by(cs, 'otg').detail).toMatch(/does not show the peripheral works/);
  });
  it('missing permission is a warning that blames neither hardware nor the user', () => {
    const cs = usbChecks(ok({ status: usbStatus({ deviceCount: 2 }), devices: [usbDevice({ hasPermission: true }), keyboard({ hasPermission: false })] }));
    expect(by(cs, 'permission').result).toBe('warning');
    expect(by(cs, 'permission').detail).toMatch(/not a hardware failure/);
    expect(cs.some(c => c.result === 'failed')).toBe(false);
  });
  it('unknown permission state is unavailable', () => {
    expect(by(usbChecks(ok({ devices: [usbDevice({ hasPermission: null })] })), 'permission').result).toBe('unavailable');
  });
  it('partial or missing interface information is not a failure', () => {
    expect(by(usbChecks(ok({ devices: [usbDevice(), usbDevice({ key: 9, interfaces: [] })] })), 'interfaces').result).toBe('warning');
    expect(by(usbChecks(ok({ devices: [usbDevice({ interfaces: [] })] })), 'interfaces').result).toBe('unavailable');
  });
  it('an unreadable list is unavailable, not "no device"', () => {
    const cs = usbChecks(ok({ devices: null }));
    expect(by(cs, 'attachment').result).toBe('unavailable');
    expect(by(cs, 'discovery').result).toBe('unavailable');
  });
  it('never puts a device id or name in a check detail', () => {
    const cs = usbChecks(ok({ devices: [usbDevice()] }));
    expect(JSON.stringify(cs)).not.toMatch(/0x0781|Test Drive|Test Maker/);
  });
});
