import type { Target } from '../config/types.js';
import { NotImplementedError } from '../utils/errors.js';

/**
 * Installs the build on an iOS simulator or a physical device.
 *
 * TODO(iOS): `xcrun simctl install` for simulators and `xcrun devicectl` for
 * physical devices. Both are part of step 3.
 */
export function installOnIos(_artifactPath: string, _target: Target): Promise<void> {
  return Promise.reject(new NotImplementedError('Installing on iOS'));
}
