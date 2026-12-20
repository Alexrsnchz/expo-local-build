import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { findReadyDevices, parseDevices } from '../src/install/android.js';
import { formatCommand } from '../src/utils/process.js';
import { resolveAdb, resolveJdkTool } from '../src/utils/tools.js';

const OUTPUT = [
  '* daemon started successfully',
  'List of devices attached',
  'emulator-5554\tdevice',
  'R58M123ABC\tunauthorized',
  '192.168.1.20:5555\tdevice',
  '',
].join('\r\n');

describe('parseDevices', () => {
  it('reads only the lines with devices', () => {
    expect(parseDevices(OUTPUT)).toEqual([
      { serial: 'emulator-5554', state: 'device' },
      { serial: 'R58M123ABC', state: 'unauthorized' },
      { serial: '192.168.1.20:5555', state: 'device' },
    ]);
  });
});

describe('findReadyDevices', () => {
  it('separates emulators from physical devices', () => {
    expect(findReadyDevices(parseDevices(OUTPUT), 'emulator', 'a.apk')).toEqual(['emulator-5554']);
    expect(findReadyDevices(parseDevices(OUTPUT), 'device', 'a.apk')).toEqual([
      '192.168.1.20:5555',
    ]);
  });

  it('says what is wrong and how to install the finished build', () => {
    const devices = [{ serial: 'R58M123ABC', state: 'unauthorized' }];
    const find = () => findReadyDevices(devices, 'device', 'adb install -r a.apk');
    expect(find).toThrow('R58M123ABC is unauthorized');
    expect(find).toThrow('run: adb install -r a.apk');
  });
});

describe('formatCommand', () => {
  it('quotes only what needs it', () => {
    const args = ['-s', '192.168.1.20:5555', 'install', 'C:\\dev\\app\\a.apk'];
    expect(formatCommand('C:\\sdk\\adb.exe', args, 'win32')).toBe(
      'C:\\sdk\\adb.exe -s 192.168.1.20:5555 install C:\\dev\\app\\a.apk',
    );
    expect(formatCommand('/my sdk/adb', ['/my app/a.apk'], 'linux')).toBe(
      '"/my sdk/adb" "/my app/a.apk"',
    );
  });

  it('can be pasted in PowerShell when the program has spaces', () => {
    expect(formatCommand('C:\\my sdk\\adb.exe', ['devices'], 'win32')).toBe(
      '& "C:\\my sdk\\adb.exe" devices',
    );
  });
});

describe('tools', () => {
  it('come from the folder in the environment, or else from the PATH', () => {
    expect(resolveAdb({ ANDROID_HOME: 'sdk' }, 'win32')).toBe(
      path.join('sdk', 'platform-tools', 'adb.exe'),
    );
    expect(resolveAdb({}, 'win32')).toBe('adb');
    expect(resolveJdkTool('javac', { JAVA_HOME: 'jdk' }, 'linux')).toBe(
      path.join('jdk', 'bin', 'javac'),
    );
    expect(resolveJdkTool('javac', { JAVA_HOME: '' }, 'linux')).toBe('javac');
  });
});
